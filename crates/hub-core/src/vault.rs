//! The local data folder: safe reads and atomic writes of records, binary
//! attachments, trash, directory listings and the document feed for search.
use crate::error::{HubError, Result};
use crate::frontmatter::{self, parse_lenient, split};
use crate::paths::{self, is_noise, resolve, to_rel};
use crate::time;
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const WARN_BYTES: u64 = 20 * 1024 * 1024;
pub const MAX_BYTES: u64 = 50 * 1024 * 1024;
pub const TRASH_DIR: &str = "_trash";
const TRASH_MANIFEST: &str = "deleted.json";
const OWN_WRITE_WINDOW: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Serialize)]
pub struct Document {
    pub path: String,
    pub raw: String,
    pub frontmatter: Value,
    pub has_frontmatter: bool,
    pub body: String,
    /// Git blob id of the content; pass it back on save to detect changes made underneath you.
    pub hash: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SaveResult {
    pub path: String,
    pub hash: String,
    /// Set when the file changed on disk since it was opened: your text was saved here
    /// instead and the original keeps the other version (spec 8.3).
    pub conflict_copy: Option<String>,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Entry {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct IndexDoc {
    pub path: String,
    pub frontmatter: Value,
    pub body: String,
    pub modified: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TrashItem {
    pub trash_path: String,
    pub original_path: String,
    pub deleted_at: String,
}

pub struct Vault {
    root: PathBuf,
    own_writes: Mutex<HashMap<String, (String, Instant)>>,
}

pub fn hash_bytes(b: &[u8]) -> String {
    git2::Oid::hash_object(git2::ObjectType::Blob, b).map(|o| o.to_string()).unwrap_or_default()
}

/// Write to a temp file in the same folder, flush to disk, then rename over the target.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    let dir = path.parent().ok_or_else(|| HubError::Invalid("Bad path".into()))?;
    fs::create_dir_all(dir)?;
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let tmp = dir.join(format!(".{name}.{}.tmp", ulid::Ulid::new()));
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(())
}

pub fn size_check(len: u64) -> Result<Option<String>> {
    if len > MAX_BYTES {
        return Err(HubError::TooLarge(format!(
            "This file is {:.0} MB. Files over 50 MB can't go into the repo; put it in your cloud drive and add a link instead.",
            len as f64 / 1048576.0
        )));
    }
    if len > WARN_BYTES {
        return Ok(Some(format!(
            "This file is {:.0} MB. Large files slow down sync; consider a cloud-drive link.",
            len as f64 / 1048576.0
        )));
    }
    Ok(None)
}

/// `Account Determination.md` -> `Account Determination (conflict 2026-12-13 1853).md`
pub fn conflict_copy_path(path: &Path) -> PathBuf {
    let dir = path.parent().unwrap_or(Path::new(""));
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("file");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("");
    let base = format!("{stem} (conflict {})", time::conflict_stamp(time::now()));
    paths::unique_path(dir, &base, ext, " ")
}

/// True for names produced by `conflict_copy_path`.
pub fn is_conflict_copy(rel: &str) -> bool {
    conflict_original(rel).is_some()
}

/// Original path for a conflict copy, if `rel` is one.
pub fn conflict_original(rel: &str) -> Option<String> {
    let re = regex_conflict();
    let (dir, name) = match rel.rfind('/') {
        Some(i) => (&rel[..=i], &rel[i + 1..]),
        None => ("", rel),
    };
    let caps = re.captures(name)?;
    let stem = caps.get(1)?.as_str();
    let ext = caps.get(2).map(|m| m.as_str()).unwrap_or("");
    Some(format!("{dir}{stem}{ext}"))
}

fn regex_conflict() -> &'static regex::Regex {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    RE.get_or_init(|| regex::Regex::new(r"^(.*) \(conflict \d{4}-\d{2}-\d{2} \d{4}\)(?: \d+)?(\.[^.]+)?$").unwrap())
}

impl Vault {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Vault { root: root.into(), own_writes: Mutex::new(HashMap::new()) }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn abs(&self, rel: &str) -> Result<PathBuf> {
        resolve(&self.root, rel)
    }

    pub fn rel(&self, abs: &Path) -> String {
        to_rel(&self.root, abs).unwrap_or_default()
    }

    pub fn exists(&self, rel: &str) -> bool {
        self.abs(rel).map(|p| p.exists()).unwrap_or(false)
    }

    pub fn read(&self, rel: &str) -> Result<Document> {
        let p = self.abs(rel)?;
        if !p.is_file() {
            return Err(HubError::NotFound(format!("{rel} does not exist")));
        }
        let bytes = fs::read(&p)?;
        let hash = hash_bytes(&bytes);
        let raw = String::from_utf8_lossy(&bytes).into_owned();
        let s = split(&raw);
        let frontmatter = parse_lenient(s.yaml.as_deref());
        Ok(Document {
            path: rel.replace('\\', "/"),
            has_frontmatter: s.yaml.is_some(),
            body: s.body,
            frontmatter,
            raw,
            hash,
        })
    }

    fn remember_write(&self, rel: &str, hash: &str) {
        let mut m = self.own_writes.lock().unwrap();
        m.retain(|_, (_, t)| t.elapsed() < OWN_WRITE_WINDOW);
        m.insert(rel.to_string(), (hash.to_string(), Instant::now()));
    }

    /// Did the app itself just write this exact content? Used to tell our own
    /// saves apart from edits made in Notepad / Obsidian / Explorer.
    pub fn is_own_write(&self, rel: &str) -> bool {
        let m = self.own_writes.lock().unwrap();
        let Some((h, t)) = m.get(rel) else { return false };
        if t.elapsed() > OWN_WRITE_WINDOW {
            return false;
        }
        match self.abs(rel).ok().and_then(|p| fs::read(p).ok()) {
            Some(b) => &hash_bytes(&b) == h,
            None => false,
        }
    }

    fn current_hash(&self, p: &Path) -> Option<String> {
        fs::read(p).ok().map(|b| hash_bytes(&b))
    }

    /// Write bytes to `rel`. If `expected_hash` is given and the file on disk no
    /// longer matches it, the new bytes go to a conflict copy instead.
    pub fn write_bytes(&self, rel: &str, bytes: &[u8], expected_hash: Option<&str>) -> Result<SaveResult> {
        let warning = size_check(bytes.len() as u64)?;
        let p = self.abs(rel)?;
        let mut target = p.clone();
        let mut conflict_copy = None;
        if let Some(exp) = expected_hash {
            if let Some(cur) = self.current_hash(&p) {
                if cur != exp && cur != hash_bytes(bytes) {
                    target = conflict_copy_path(&p);
                    conflict_copy = Some(self.rel(&target));
                }
            }
        }
        write_atomic(&target, bytes)?;
        let hash = hash_bytes(bytes);
        let trel = self.rel(&target);
        self.remember_write(&trel, &hash);
        Ok(SaveResult { path: trel, hash, conflict_copy, warning })
    }

    pub fn write_text(&self, rel: &str, raw: &str, expected_hash: Option<&str>) -> Result<SaveResult> {
        self.write_bytes(rel, raw.as_bytes(), expected_hash)
    }

    /// Replace only the body; frontmatter bytes are kept except `updated`.
    pub fn save_body(&self, rel: &str, body: &str, expected_hash: Option<&str>) -> Result<SaveResult> {
        let cur = self.read(rel)?;
        let s = split(&cur.raw);
        let yaml = s.yaml.map(|y| touch_updated(&y));
        let raw = frontmatter::join(yaml.as_deref(), body);
        if raw == cur.raw {
            return Ok(SaveResult { path: cur.path, hash: cur.hash, conflict_copy: None, warning: None });
        }
        self.write_text(rel, &raw, expected_hash)
    }

    /// Patch frontmatter fields (and `updated`), preserving everything else.
    pub fn set_fields(&self, rel: &str, fields: &Map<String, Value>) -> Result<SaveResult> {
        let cur = self.read(rel)?;
        let s = split(&cur.raw);
        let yaml = s.yaml.unwrap_or_default();
        let pairs: Vec<(&str, Value)> = fields.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
        let mut yaml = frontmatter::set_fields(&yaml, &pairs);
        if !fields.contains_key("updated") {
            yaml = touch_updated(&yaml);
        }
        // Refuse to write YAML that would not parse back.
        frontmatter::parse(&yaml)?;
        let raw = frontmatter::join(Some(&yaml), &s.body);
        self.write_text(rel, &raw, Some(&cur.hash))
    }

    /// Create a new file; fails if it already exists.
    pub fn create_text(&self, rel: &str, raw: &str) -> Result<SaveResult> {
        let p = self.abs(rel)?;
        if p.exists() {
            return Err(HubError::AlreadyExists(format!("{rel} already exists")));
        }
        self.write_text(rel, raw, None)
    }

    pub fn create_dir(&self, rel: &str) -> Result<()> {
        fs::create_dir_all(self.abs(rel)?)?;
        Ok(())
    }

    /// Move a file or folder; never overwrites.
    pub fn rename(&self, from: &str, to: &str) -> Result<()> {
        let a = self.abs(from)?;
        let b = self.abs(to)?;
        if !a.exists() {
            return Err(HubError::NotFound(format!("{from} does not exist")));
        }
        let same_ignoring_case = a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase();
        if b.exists() && !same_ignoring_case {
            return Err(HubError::AlreadyExists(format!("{to} already exists")));
        }
        if let Some(parent) = b.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::rename(&a, &b)?;
        Ok(())
    }

    pub fn list_dir(&self, rel: &str) -> Result<Vec<Entry>> {
        let p = self.abs(rel)?;
        let mut out = Vec::new();
        for e in fs::read_dir(&p)? {
            let e = e?;
            let abs = e.path();
            let r = self.rel(&abs);
            let name = e.file_name().to_string_lossy().into_owned();
            if is_noise(&r) || name == ".git" || name.starts_with('.') {
                continue;
            }
            let md = e.metadata()?;
            out.push(Entry {
                path: r,
                name,
                is_dir: md.is_dir(),
                size: if md.is_dir() { 0 } else { md.len() },
                modified: md.modified().ok().map(|t| time::iso(chrono::DateTime::<chrono::Local>::from(t))),
            });
        }
        out.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        Ok(out)
    }

    /// All Markdown files (relative paths), skipping .git, _trash and _templates when asked.
    pub fn markdown_files(&self, include_system: bool) -> Vec<String> {
        self.content_files(include_system, false)
    }

    /// Markdown files plus, when `with_docx`, Word files (study chapters).
    pub fn content_files(&self, include_system: bool, with_docx: bool) -> Vec<String> {
        let mut out = Vec::new();
        let mut stack = vec![self.root.clone()];
        while let Some(dir) = stack.pop() {
            let Ok(rd) = fs::read_dir(&dir) else { continue };
            for e in rd.flatten() {
                let p = e.path();
                let name = e.file_name().to_string_lossy().into_owned();
                if name == ".git" || name.starts_with('.') {
                    continue;
                }
                if p.is_dir() {
                    if !include_system && dir == self.root && (name == TRASH_DIR || name == "_templates") {
                        continue;
                    }
                    stack.push(p);
                } else if name.ends_with(".md") || (with_docx && name.to_lowercase().ends_with(".docx")) {
                    let r = self.rel(&p);
                    if !is_noise(&r) {
                        out.push(r);
                    }
                }
            }
        }
        out.sort();
        out
    }

    /// Every record with parsed frontmatter and body, for the search index.
    pub fn index_documents(&self) -> Vec<IndexDoc> {
        use rayon::prelude::*;
        // Parsing thousands of files is the heaviest job in the app: spread it over all cores.
        self.content_files(false, true)
            .par_iter()
            .filter_map(|r| self.index_doc(r))
            .collect()
    }

    pub fn index_doc(&self, rel: &str) -> Option<IndexDoc> {
        let p = self.abs(rel).ok()?;
        let modified = fs::metadata(&p).ok()?.modified().ok().map(|t| time::iso(chrono::DateTime::<chrono::Local>::from(t)));
        if rel.to_lowercase().ends_with(".docx") {
            // Word chapters carry no frontmatter: describe them from their location.
            let body = crate::docx::extract_text(&fs::read(&p).ok()?).ok()?;
            let parts: Vec<&str> = rel.split('/').collect();
            let title = p.file_stem()?.to_string_lossy().into_owned();
            let topic = if parts.len() >= 3 && parts[0] == "03-study" { parts[1] } else { "" };
            let frontmatter = serde_json::json!({ "type": "chapter", "title": title, "topic": topic, "format": "docx" });
            return Some(IndexDoc { path: rel.to_string(), frontmatter, body, modified });
        }
        let raw = fs::read_to_string(&p).ok()?;
        let s = split(&raw);
        Some(IndexDoc { path: rel.to_string(), frontmatter: parse_lenient(s.yaml.as_deref()), body: s.body, modified })
    }

    /// Apply `f` to every Markdown file's text; write those it changes. Returns changed paths.
    pub fn rewrite_markdown(&self, f: impl Fn(&str) -> Option<String> + Sync) -> Result<Vec<String>> {
        use rayon::prelude::*;
        let results: Vec<Result<Option<String>>> = self
            .markdown_files(false)
            .into_par_iter()
            .map(|r| {
                let p = self.abs(&r)?;
                let Ok(text) = fs::read_to_string(&p) else { return Ok(None) };
                match f(&text) {
                    Some(new) if new != text => {
                        self.write_text(&r, &new, None)?;
                        Ok(Some(r))
                    }
                    _ => Ok(None),
                }
            })
            .collect();
        let mut changed = Vec::new();
        for r in results {
            if let Some(p) = r? {
                changed.push(p);
            }
        }
        changed.sort();
        Ok(changed)
    }

    // ---------- trash (spec P6: deletions are recoverable) ----------

    pub fn trash(&self, rel: &str) -> Result<String> {
        if rel.is_empty() || rel.starts_with(TRASH_DIR) || rel.starts_with("_settings") && !rel.contains("wallpapers") && !rel.starts_with("_settings/profile/") {
            return Err(HubError::Invalid(format!("{rel} can't be deleted")));
        }
        let stamp = time::compact_stamp(time::now());
        let mut dest = format!("{TRASH_DIR}/{stamp}/{rel}");
        let mut n = 2;
        while self.exists(&dest) {
            dest = format!("{TRASH_DIR}/{stamp}-{n}/{rel}");
            n += 1;
        }
        self.rename(rel, &dest)?;
        let batch = dest.splitn(3, '/').take(2).collect::<Vec<_>>().join("/");
        let manifest = serde_json::json!({ "original": rel, "deleted_at": time::iso(time::now()) });
        write_atomic(&self.abs(&batch)?.join(TRASH_MANIFEST), manifest.to_string().as_bytes())?;
        Ok(dest)
    }

    pub fn list_trash(&self) -> Result<Vec<TrashItem>> {
        let mut out = Vec::new();
        let base = self.root.join(TRASH_DIR);
        let Ok(rd) = fs::read_dir(&base) else { return Ok(out) };
        for batch in rd.flatten() {
            let stamp = batch.file_name().to_string_lossy().into_owned();
            let Ok(m) = fs::read_to_string(batch.path().join(TRASH_MANIFEST)) else { continue };
            let Ok(v) = serde_json::from_str::<Value>(&m) else { continue };
            let Some(original) = v["original"].as_str() else { continue };
            out.push(TrashItem {
                trash_path: format!("{TRASH_DIR}/{stamp}/{original}"),
                original_path: original.to_string(),
                deleted_at: parse_stamp(&stamp).map(time::iso).unwrap_or_default(),
            });
        }
        out.sort_by(|a, b| b.deleted_at.cmp(&a.deleted_at));
        Ok(out)
    }

    pub fn restore(&self, trash_rel: &str) -> Result<String> {
        let original = trash_rel
            .strip_prefix(&format!("{TRASH_DIR}/"))
            .and_then(|r| r.split_once('/').map(|(_, o)| o.to_string()))
            .ok_or_else(|| HubError::Invalid("Not a trash path".into()))?;
        let mut dest = original.clone();
        if self.exists(&dest) {
            let p = self.abs(&original)?;
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("restored").to_string();
            let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("").to_string();
            let u = paths::unique_path(p.parent().unwrap(), &format!("{stem} (restored)"), &ext, " ");
            dest = self.rel(&u);
        }
        self.rename(trash_rel, &dest)?;
        let batch = trash_rel.splitn(3, '/').take(2).collect::<Vec<_>>().join("/");
        let _ = fs::remove_dir_all(self.abs(&batch)?);
        Ok(dest)
    }

    /// Remove trash batches older than `days`. Returns how many batches went.
    pub fn purge_trash(&self, days: i64) -> Result<usize> {
        let base = self.root.join(TRASH_DIR);
        let cutoff = time::now() - chrono::Duration::days(days);
        let mut n = 0;
        for e in fs::read_dir(&base).into_iter().flatten().flatten() {
            let stamp = e.file_name().to_string_lossy().into_owned();
            if let Some(t) = parse_stamp(&stamp) {
                if t < cutoff {
                    fs::remove_dir_all(e.path())?;
                    n += 1;
                }
            }
        }
        Ok(n)
    }
}

fn parse_stamp(s: &str) -> Option<chrono::DateTime<chrono::Local>> {
    let core = s.get(..15)?;
    let naive = chrono::NaiveDateTime::parse_from_str(core, "%Y%m%d-%H%M%S").ok()?;
    naive.and_local_timezone(chrono::Local).single()
}

/// Set `updated:` to now if the frontmatter has that key.
pub fn touch_updated(yaml: &str) -> String {
    if yaml.lines().any(|l| l.starts_with("updated:")) {
        frontmatter::set_fields(yaml, &[("updated", Value::String(time::iso(time::now())))])
    } else {
        yaml.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn vault() -> (tempfile::TempDir, Vault) {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path());
        (d, v)
    }

    #[test]
    fn save_body_keeps_frontmatter_except_updated() {
        let (_d, v) = vault();
        let raw = "---\ntype: chapter\nweird_field: [1, 2]   # mine\nupdated: 2020-01-01T00:00:00+00:00\n---\nold\n";
        v.create_text("a/b.md", raw).unwrap();
        let doc = v.read("a/b.md").unwrap();
        v.save_body("a/b.md", "new body\n", Some(&doc.hash)).unwrap();
        let after = v.read("a/b.md").unwrap();
        assert_eq!(after.body, "new body\n");
        assert!(after.raw.contains("weird_field: [1, 2]   # mine\n"));
        assert!(after.raw.starts_with("---\ntype: chapter\nweird_field"));
        assert_ne!(after.frontmatter["updated"], "2020-01-01T00:00:00+00:00");
        assert!(!after.raw.contains("updated: \""), "updated must stay unquoted: {}", after.raw);
    }

    #[test]
    fn stale_save_goes_to_conflict_copy() {
        let (_d, v) = vault();
        v.create_text("n.md", "---\ntype: doc\n---\nv1\n").unwrap();
        let doc = v.read("n.md").unwrap();
        // Someone else (a pull, Notepad) changes the file.
        fs::write(v.abs("n.md").unwrap(), "---\ntype: doc\n---\nremote\n").unwrap();
        let r = v.save_body("n.md", "mine\n", Some(&doc.hash)).unwrap();
        let copy = r.conflict_copy.expect("conflict copy");
        assert!(is_conflict_copy(&copy));
        assert_eq!(conflict_original(&copy).unwrap(), "n.md");
        assert_eq!(v.read("n.md").unwrap().body, "remote\n");
        assert_eq!(v.read(&copy).unwrap().body, "mine\n");
    }

    #[test]
    fn set_fields_patches() {
        let (_d, v) = vault();
        v.create_text("t.md", "---\ntype: task\nstatus: draft            # draft | done\nx: keep\n---\nbody\n").unwrap();
        let mut m = Map::new();
        m.insert("status".into(), json!("done"));
        v.set_fields("t.md", &m).unwrap();
        let d = v.read("t.md").unwrap();
        assert_eq!(d.frontmatter["status"], "done");
        assert_eq!(d.frontmatter["x"], "keep");
        assert!(d.raw.contains("# draft | done"));
        assert_eq!(d.body, "body\n");
    }

    #[test]
    fn size_limits() {
        assert!(size_check(MAX_BYTES + 1).is_err());
        assert!(size_check(WARN_BYTES + 1).unwrap().is_some());
        assert!(size_check(10).unwrap().is_none());
    }

    #[test]
    fn trash_and_restore() {
        let (_d, v) = vault();
        v.create_text("03-study/p/ch/Ch.md", "x").unwrap();
        let t = v.trash("03-study/p/ch").unwrap();
        assert!(!v.exists("03-study/p/ch"));
        let items = v.list_trash().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].original_path, "03-study/p/ch");
        assert_eq!(items[0].trash_path, t);
        let back = v.restore(&t).unwrap();
        assert_eq!(back, "03-study/p/ch");
        assert!(v.exists("03-study/p/ch/Ch.md"));
        assert!(v.list_trash().unwrap().is_empty());
        assert!(v.trash("_settings/profile.md").is_err());
    }

    #[test]
    fn purge_old_trash() {
        let (_d, v) = vault();
        v.create_text("_trash/20200101-000000/a.md", "x").unwrap();
        v.create_text("_trash/20200101-000000/deleted.json", r#"{"original":"a.md"}"#).unwrap();
        v.create_text("a.md", "y").unwrap();
        v.trash("a.md").unwrap();
        assert_eq!(v.purge_trash(30).unwrap(), 1);
        assert_eq!(v.list_trash().unwrap().len(), 1);
    }

    #[test]
    fn index_skips_system_folders() {
        let (_d, v) = vault();
        v.create_text("03-study/a.md", "---\ntype: doc\ntitle: OBYC\n---\nBSX").unwrap();
        v.create_text("_templates/doc.md", "x").unwrap();
        v.create_text("_trash/20260101-000000/b.md", "x").unwrap();
        v.create_text(".obsidian/x.md", "x").unwrap();
        v.write_bytes("03-study/P/Ch/Ch.docx", &crate::docx::blank_document("OBYC in Word").unwrap(), None).unwrap();
        let mut docs = v.index_documents();
        docs.sort_by(|a, b| a.path.cmp(&b.path));
        assert_eq!(docs.len(), 2);
        assert_eq!(docs[0].frontmatter["type"], "chapter");
        assert_eq!(docs[0].frontmatter["topic"], "P");
        assert!(docs[0].body.contains("OBYC in Word"));
        let docs = vec![docs[1].clone()];
        assert_eq!(docs[0].frontmatter["title"], "OBYC");
    }

    #[test]
    fn own_writes_are_recognised() {
        let (_d, v) = vault();
        v.create_text("x.md", "a").unwrap();
        assert!(v.is_own_write("x.md"));
        fs::write(v.abs("x.md").unwrap(), "changed in notepad").unwrap();
        assert!(!v.is_own_write("x.md"));
    }
}
