//! Study material: Topic > Chapter, where each chapter is a Word file.
//!
//! Layout (human-readable names so it reads well in File Explorer):
//!   `03-study/<Topic>/`                         a topic is just a folder
//!   `03-study/<Topic>/<Chapter>/<Chapter>.docx` the chapter: the master copy of its text
//!
//! Creating a chapter needs only the topic and the chapter title. No metadata
//! files, no status fields: the Word file is the whole record. The app opens it
//! in Microsoft Word; Git sync and search pick it up like any other file.
use crate::docx;
use crate::error::{HubError, Result};
use crate::paths::sanitize_file_name;
use crate::vault::Vault;
use serde::Serialize;

pub const STUDY: &str = "03-study";
pub const CHAPTER_EXT: &str = "docx";
/// Optional user template: copied as-is for every new chapter.
pub const USER_TEMPLATE: &str = "_templates/chapter.docx";

#[derive(Debug, Clone, Serialize)]
pub struct Created {
    /// The file to open (in Word for chapters).
    pub path: String,
    /// The folder that was created.
    pub dir: String,
    /// For Markdown records: byte offset where the body starts. 0 for Word files.
    pub body_offset: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct TopicSummary {
    pub name: String,
    pub dir: String,
    pub chapter_count: usize,
    pub modified: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ChapterSummary {
    pub title: String,
    pub topic: String,
    pub dir: String,
    /// The Word file.
    pub path: String,
    pub size: u64,
    pub modified: Option<String>,
}

fn clean_name(kind: &str, input: &str) -> Result<String> {
    if input.trim().is_empty() {
        return Err(HubError::Invalid(format!("Give the {kind} a name")));
    }
    Ok(sanitize_file_name(input))
}

fn child_dirs(v: &Vault, rel: &str) -> Vec<crate::vault::Entry> {
    v.list_dir(rel)
        .map(|es| {
            es.into_iter()
                .filter(|e| e.is_dir && !e.name.starts_with('_'))
                .collect()
        })
        .unwrap_or_default()
}

fn find_dir_ci(v: &Vault, parent: &str, name: &str) -> Option<String> {
    child_dirs(v, parent)
        .into_iter()
        .find(|e| e.name.eq_ignore_ascii_case(name))
        .map(|e| e.path)
}

pub fn create_topic(v: &Vault, name: &str) -> Result<TopicSummary> {
    let name = clean_name("topic", name)?;
    if find_dir_ci(v, STUDY, &name).is_some() {
        return Err(HubError::AlreadyExists(format!(
            "Topic \"{name}\" already exists"
        )));
    }
    let dir = format!("{STUDY}/{name}");
    v.create_dir(&dir)?;
    Ok(TopicSummary {
        name,
        dir,
        chapter_count: 0,
        modified: None,
    })
}

/// The top-priority flow: Topic + Chapter title -> `<Chapter>.docx`, ready to open in Word.
/// The topic folder is created on the fly if it doesn't exist yet.
pub fn create_chapter(v: &Vault, topic: &str, title: &str) -> Result<Created> {
    let bytes = match std::fs::read(v.abs(USER_TEMPLATE)?) {
        Ok(b) => b,
        Err(_) => docx::blank_document(&clean_name("chapter", title)?)?,
    };
    write_chapter(v, topic, title, &bytes)
}

/// Same as `create_chapter`, but the chapter starts as a copy of an existing Word
/// file on this PC (the source file is never moved or changed).
pub fn import_chapter(
    v: &Vault,
    topic: &str,
    title: &str,
    source: &std::path::Path,
    large_folder: Option<&std::path::Path>,
) -> Result<Created> {
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if ext != CHAPTER_EXT {
        return Err(HubError::Invalid(
            "Pick a Word document (.docx). Older .doc files: open in Word and Save As .docx first."
                .into(),
        ));
    }
    let len = std::fs::metadata(source)?.len();
    if crate::large::too_big(len) {
        let folder = large_folder.ok_or_else(|| crate::large::no_folder_error(len))?;
        let mut head = [0u8; 2];
        use std::io::Read;
        std::fs::File::open(source)?.read_exact(&mut head)?;
        if &head != b"PK" {
            return Err(HubError::Invalid(
                "That file doesn't look like a Word .docx document".into(),
            ));
        }
        let (dir, path) = new_chapter_dir(v, topic, title)?;
        v.create_dir(&dir)?;
        let o = crate::large::offload(v, folder, &path, source, false)?;
        return Ok(Created {
            path: o.card,
            dir,
            body_offset: 0,
        });
    }
    let bytes = std::fs::read(source)?;
    if !bytes.starts_with(b"PK") {
        return Err(HubError::Invalid(
            "That file doesn't look like a Word .docx document".into(),
        ));
    }
    write_chapter(v, topic, title, &bytes)
}

fn write_chapter(v: &Vault, topic: &str, title: &str, bytes: &[u8]) -> Result<Created> {
    let (dir, path) = new_chapter_dir(v, topic, title)?;
    v.create_dir(&dir)?;
    v.write_bytes(&path, bytes, None)?;
    Ok(Created {
        path,
        dir,
        body_offset: 0,
    })
}

/// Checks names and duplicates; creates the topic if needed. Returns (chapter dir, Word file path).
fn new_chapter_dir(v: &Vault, topic: &str, title: &str) -> Result<(String, String)> {
    let topic = clean_name("topic", topic)?;
    let title = clean_name("chapter", title)?;
    let topic_dir = match find_dir_ci(v, STUDY, &topic) {
        Some(d) => d,
        None => create_topic(v, &topic)?.dir,
    };
    if find_dir_ci(v, &topic_dir, &title).is_some() {
        return Err(HubError::AlreadyExists(format!(
            "Chapter \"{title}\" already exists in {topic}"
        )));
    }
    let dir = format!("{topic_dir}/{title}");
    let path = format!("{dir}/{title}.{CHAPTER_EXT}");
    Ok((dir, path))
}

pub fn list_topics(v: &Vault) -> Result<Vec<TopicSummary>> {
    let mut out: Vec<TopicSummary> = child_dirs(v, STUDY)
        .into_iter()
        .map(|e| TopicSummary {
            chapter_count: child_dirs(v, &e.path).len(),
            name: e.name,
            dir: e.path,
            modified: e.modified,
        })
        .collect();
    out.sort_by_key(|t| t.name.to_lowercase());
    Ok(out)
}

/// The Word file in a chapter folder: `<folder name>.docx`, else the first .docx.
pub fn chapter_file(v: &Vault, chapter_dir: &str) -> Option<crate::vault::Entry> {
    let name = chapter_dir.rsplit('/').next()?;
    let files: Vec<_> = v
        .list_dir(chapter_dir)
        .ok()?
        .into_iter()
        .filter(|e| {
            let n = e.name.to_lowercase();
            !e.is_dir
                && (n.ends_with(".docx") || n.ends_with(".docx.cloud.md"))
                && !crate::vault::is_conflict_copy(&e.path)
        })
        .collect();
    let want = format!("{name}.{CHAPTER_EXT}").to_lowercase();
    let want_card = crate::large::card_path(&want);
    files
        .iter()
        .find(|e| e.name.to_lowercase() == want)
        .or_else(|| files.iter().find(|e| e.name.to_lowercase() == want_card))
        .cloned()
        .or_else(|| files.into_iter().next())
}

pub fn list_chapters(v: &Vault, topic_dir: &str) -> Result<Vec<ChapterSummary>> {
    let topic = topic_dir.rsplit('/').next().unwrap_or("").to_string();
    let mut out: Vec<ChapterSummary> = child_dirs(v, topic_dir)
        .into_iter()
        .filter_map(|d| {
            let f = chapter_file(v, &d.path)?;
            Some(ChapterSummary {
                title: d.name,
                topic: topic.clone(),
                dir: d.path,
                path: f.path,
                size: f.size,
                modified: f.modified,
            })
        })
        .collect();
    out.sort_by_key(|c| c.title.to_lowercase());
    Ok(out)
}

/// Rename a chapter: folder and Word file move together.
pub fn rename_chapter(v: &Vault, chapter_dir: &str, new_title: &str) -> Result<ChapterSummary> {
    let new_title = clean_name("chapter", new_title)?;
    let file = chapter_file(v, chapter_dir)
        .ok_or_else(|| HubError::NotFound(format!("No Word file in {chapter_dir}")))?;
    let (topic_dir, _) = chapter_dir
        .rsplit_once('/')
        .ok_or_else(|| HubError::Invalid("Not a chapter folder".into()))?;
    let new_dir = format!("{topic_dir}/{new_title}");
    if let Some(existing) = find_dir_ci(v, topic_dir, &new_title) {
        if existing != chapter_dir {
            return Err(HubError::AlreadyExists(format!(
                "Chapter \"{new_title}\" already exists"
            )));
        }
    }
    if new_dir != chapter_dir {
        v.rename(chapter_dir, &new_dir)?;
    }
    let moved = format!("{new_dir}/{}", file.name);
    let mut new_path = format!("{new_dir}/{new_title}.{CHAPTER_EXT}");
    if crate::large::is_card(&file.name) {
        // The Word file itself stays put in Google Drive; only the card is renamed.
        new_path = crate::large::card_path(&new_path);
    }
    if moved != new_path {
        v.rename(&moved, &new_path)?;
    }
    list_chapters(v, topic_dir)?
        .into_iter()
        .find(|c| c.path == new_path)
        .ok_or_else(|| HubError::NotFound(new_path))
}

pub fn rename_topic(v: &Vault, topic_dir: &str, new_name: &str) -> Result<TopicSummary> {
    let new_name = clean_name("topic", new_name)?;
    let new_dir = format!("{STUDY}/{new_name}");
    if let Some(existing) = find_dir_ci(v, STUDY, &new_name) {
        if existing != topic_dir {
            return Err(HubError::AlreadyExists(format!(
                "Topic \"{new_name}\" already exists"
            )));
        }
    }
    if new_dir != topic_dir {
        v.rename(topic_dir, &new_dir)?;
    }
    Ok(TopicSummary {
        chapter_count: child_dirs(v, &new_dir).len(),
        name: new_name,
        dir: new_dir,
        modified: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, Vault) {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path());
        crate::seed::ensure_structure(&v).unwrap();
        (d, v)
    }

    #[test]
    fn import_copies_an_existing_word_file() {
        let (d, v) = setup();
        let src = d.path().join("outside.docx");
        let bytes = docx::blank_document("Imported").unwrap();
        std::fs::write(&src, &bytes).unwrap();
        let c = import_chapter(&v, "Procurement", "Pricing Procedure", &src, None).unwrap();
        assert_eq!(
            c.path,
            "03-study/Procurement/Pricing Procedure/Pricing Procedure.docx"
        );
        assert_eq!(std::fs::read(v.abs(&c.path).unwrap()).unwrap(), bytes);
        assert!(src.exists(), "source is copied, never moved");
        assert_eq!(
            import_chapter(&v, "Procurement", "Pricing Procedure", &src, None)
                .unwrap_err()
                .kind(),
            "already_exists"
        );
        let txt = d.path().join("notes.txt");
        std::fs::write(&txt, "hi").unwrap();
        assert!(import_chapter(&v, "Procurement", "X", &txt, None).is_err());
    }

    #[test]
    fn big_word_file_goes_to_google_drive_and_still_lists() {
        let (d, v) = setup();
        let drive = tempfile::tempdir().unwrap();
        let src = d.path().join("big.docx");
        {
            use std::io::Write;
            let mut f = std::fs::File::create(&src).unwrap();
            f.write_all(b"PK").unwrap();
            f.set_len(crate::vault::MAX_BYTES + 10).unwrap();
        }
        let len = std::fs::metadata(&src).unwrap().len();
        let e = import_chapter(&v, "MM", "Huge", &src, None).unwrap_err();
        assert_eq!(e.kind(), "too_large");
        let c = import_chapter(&v, "MM", "Huge", &src, Some(drive.path())).unwrap();
        assert_eq!(c.path, "03-study/MM/Huge/Huge.docx.cloud.md");
        let ch = list_chapters(&v, "03-study/MM").unwrap();
        assert_eq!(ch.len(), 1);
        assert_eq!(ch[0].path, c.path);
        let real = crate::large::resolve_card(&v, Some(drive.path()), &c.path).unwrap();
        assert_eq!(std::fs::metadata(real).unwrap().len(), len);
        let r = rename_chapter(&v, "03-study/MM/Huge", "Huge Book").unwrap();
        assert_eq!(r.path, "03-study/MM/Huge Book/Huge Book.docx.cloud.md");
    }

    #[test]
    fn chapter_is_a_word_file_named_after_the_title() {
        let (_d, v) = setup();
        let t0 = std::time::Instant::now();
        let c = create_chapter(&v, "Procurement", "Account Determination").unwrap();
        assert!(t0.elapsed().as_millis() < 1000);
        assert_eq!(
            c.path,
            "03-study/Procurement/Account Determination/Account Determination.docx"
        );
        let bytes = std::fs::read(v.abs(&c.path).unwrap()).unwrap();
        assert_eq!(
            docx::extract_text(&bytes).unwrap().trim().trim_start_matches(docx::HEADING_MARK),
            "Account Determination"
        );
        // Topic was created on the fly; names are case-insensitively unique.
        assert!(create_chapter(&v, "procurement", "account determination").is_err());
        let c2 = create_chapter(&v, "procurement", "Release Strategy").unwrap();
        assert!(c2.path.starts_with("03-study/Procurement/"));
        assert!(create_chapter(&v, "Procurement", "  ").is_err());
        let illegal = create_chapter(&v, "Procurement", "GR/IR: clearing?").unwrap();
        assert_eq!(
            illegal.path,
            "03-study/Procurement/GRIR clearing/GRIR clearing.docx"
        );
    }

    #[test]
    fn listing_and_renaming() {
        let (_d, v) = setup();
        create_topic(&v, "Inventory Management").unwrap();
        create_chapter(&v, "Procurement", "Account Determination").unwrap();
        create_chapter(&v, "Procurement", "Release Strategy").unwrap();
        let topics = list_topics(&v).unwrap();
        assert_eq!(
            topics
                .iter()
                .map(|t| (t.name.as_str(), t.chapter_count))
                .collect::<Vec<_>>(),
            vec![("Inventory Management", 0), ("Procurement", 2)]
        );
        let chapters = list_chapters(&v, "03-study/Procurement").unwrap();
        assert_eq!(chapters[0].title, "Account Determination");
        let r = rename_chapter(&v, &chapters[0].dir, "Automatic Account Determination").unwrap();
        assert_eq!(r.path, "03-study/Procurement/Automatic Account Determination/Automatic Account Determination.docx");
        assert!(v.exists(&r.path));
        assert!(rename_chapter(&v, &r.dir, "Release Strategy").is_err());
        let t = rename_topic(&v, "03-study/Procurement", "Sourcing and Procurement").unwrap();
        assert_eq!(t.chapter_count, 2);
    }

    #[test]
    fn user_template_wins() {
        let (_d, v) = setup();
        let tpl = docx::blank_document("My template").unwrap();
        v.write_bytes(USER_TEMPLATE, &tpl, None).unwrap();
        let c = create_chapter(&v, "Procurement", "Pricing").unwrap();
        let text = docx::extract_text(&std::fs::read(v.abs(&c.path).unwrap()).unwrap()).unwrap();
        assert_eq!(text.trim().trim_start_matches(docx::HEADING_MARK), "My template");
    }
}
