//! Files too big for GitHub (over 50 MB) live in a "large files folder" on this
//! computer, normally Google Drive for desktop (`G:\My Drive`), under
//! `SAP Learning Hub/<same path as in the hub>`. The hub keeps a small card
//! `<file name>.cloud.md` in its place, so the file still shows up, opens with
//! one click and is found by search. The card stores a path relative to the
//! large files folder, so it works on every machine that has the same Drive.
use crate::error::{HubError, Result};
use crate::frontmatter::str_field;
use crate::vault::{Vault, MAX_BYTES};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

pub const HUB_SUBDIR: &str = "SAP Learning Hub";
pub const CARD_SUFFIX: &str = ".cloud.md";

#[derive(Debug, Clone, Serialize)]
pub struct Offloaded {
    /// Hub-relative path of the card that stands in for the file.
    pub card: String,
    /// Absolute path of the file in the large files folder.
    pub external: String,
    pub size_mb: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct LargeFolder {
    /// The folder in use (configured, or Google Drive found automatically).
    pub path: Option<String>,
    /// True when `path` came from the automatic Google Drive search.
    pub detected: bool,
    /// The Google Drive folder found on this computer, if any.
    pub google_drive: Option<String>,
}

pub fn is_card(rel: &str) -> bool {
    rel.to_lowercase().ends_with(CARD_SUFFIX)
}

pub fn card_path(rel: &str) -> String {
    format!("{rel}{CARD_SUFFIX}")
}

/// Hub path of the real file a card stands for (`a/b.pdf.cloud.md` -> `a/b.pdf`).
pub fn card_target(card_rel: &str) -> &str {
    &card_rel[..card_rel.len() - CARD_SUFFIX.len()]
}

pub fn too_big(len: u64) -> bool {
    len > MAX_BYTES
}

pub fn mb(len: u64) -> f64 {
    (len as f64 / 1048576.0 * 10.0).round() / 10.0
}

/// Google Drive for desktop mounts "My Drive" as a drive letter (G: by default)
/// or, in older versions, as a folder in the user's home.
pub fn detect_google_drive() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    #[cfg(windows)]
    for l in b'D'..=b'Z' {
        let root = format!("{}:\\", l as char);
        for name in ["My Drive", "Mi unidad", "Meine Ablage", "Mon Drive"] {
            candidates.push(PathBuf::from(&root).join(name));
        }
    }
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        let home = PathBuf::from(home);
        candidates.push(home.join("Google Drive").join("My Drive"));
        candidates.push(home.join("My Drive"));
        candidates.push(home.join("Google Drive"));
    }
    candidates.into_iter().find(|p| p.is_dir())
}

/// The large files folder to use: the configured one, else Google Drive if found.
pub fn resolve_folder(configured: Option<&Path>) -> LargeFolder {
    let gd = detect_google_drive();
    let gd_s = gd.as_ref().map(|p| p.to_string_lossy().into_owned());
    match configured {
        Some(p) if !p.as_os_str().is_empty() => LargeFolder { path: Some(p.to_string_lossy().into_owned()), detected: false, google_drive: gd_s },
        _ => LargeFolder { path: gd_s.clone(), detected: gd_s.is_some(), google_drive: gd_s },
    }
}

pub fn no_folder_error(len: u64) -> HubError {
    HubError::TooLarge(format!(
        "This file is {:.0} MB, and GitHub only takes files up to 50 MB. Big files go to your Google Drive instead: install Google Drive for desktop, or pick a large files folder in Settings > Storage, then try again.",
        len as f64 / 1048576.0
    ))
}

fn copy_verified(src: &Path, dest: &Path) -> Result<u64> {
    if let Some(d) = dest.parent() {
        fs::create_dir_all(d)?;
    }
    let name = dest.file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let tmp = dest.with_file_name(format!(".{name}.{}.part", ulid::Ulid::new()));
    let n = match fs::copy(src, &tmp) {
        Ok(n) => n,
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            return Err(e.into());
        }
    };
    let want = fs::metadata(src)?.len();
    if n != want {
        let _ = fs::remove_file(&tmp);
        return Err(HubError::Invalid("The copy to the large files folder came out incomplete; nothing was changed.".into()));
    }
    if dest.exists() {
        fs::remove_file(dest)?;
    }
    fs::rename(&tmp, dest)?;
    Ok(n)
}

/// Destination in the large files folder for hub path `rel`, never overwriting
/// a different file that is already there.
fn destination(folder: &Path, rel: &str, src: &Path) -> PathBuf {
    let base = folder.join(HUB_SUBDIR).join(rel.replace('/', std::path::MAIN_SEPARATOR_STR));
    if !base.exists() || same_file(&base, src) {
        return base;
    }
    let stem = base.file_stem().and_then(|s| s.to_str()).unwrap_or("file").to_string();
    let ext = base.extension().and_then(|s| s.to_str()).map(|e| format!(".{e}")).unwrap_or_default();
    (2..).map(|i| base.with_file_name(format!("{stem} ({i}){ext}"))).find(|p| !p.exists()).unwrap()
}

fn same_file(a: &Path, b: &Path) -> bool {
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => false,
    }
}

fn card_text(title: &str, rel_in_folder: &str, size_mb: f64, folder: &Path) -> String {
    let date = crate::time::today(crate::time::now());
    let place = if folder.to_string_lossy().to_lowercase().contains("drive") { "Google Drive" } else { "large files folder" };
    let q = |s: &str| serde_json::to_string(s).unwrap_or_default();
    format!(
        "---\ntype: cloud-file\ntitle: {}\nfile: {}\nstored_in: {}\nsize_mb: {size_mb}\nadded: {date}\n---\n\n\
This file is {size_mb} MB, too big for GitHub (limit 50 MB), so it is kept in your {place} at\n`{}/{}`.\n\n\
Open it from the app as usual. Google Drive keeps it backed up and in step on your other computers.\n",
        q(title),
        q(rel_in_folder),
        q(place),
        HUB_SUBDIR,
        rel_in_folder
    )
}

/// Copy (or move) `src` into the large files folder at hub path `rel` and write
/// the card `<rel>.cloud.md` in the hub. With `move_src`, the original is only
/// removed after the copy is verified.
pub fn offload(v: &Vault, folder: &Path, rel: &str, src: &Path, move_src: bool) -> Result<Offloaded> {
    if !folder.is_dir() {
        return Err(HubError::NotFound(format!(
            "The large files folder {} isn't available. Is Google Drive running?",
            folder.display()
        )));
    }
    let dest = destination(folder, rel, src);
    let n = if same_file(&dest, src) { fs::metadata(src)?.len() } else { copy_verified(src, &dest)? };
    let rel_in_folder = dest
        .strip_prefix(folder.join(HUB_SUBDIR))
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_else(|_| rel.to_string());
    let title = Path::new(rel).file_name().and_then(|n| n.to_str()).unwrap_or(rel).to_string();
    let card = card_path(rel);
    v.write_text(&card, &card_text(&title, &rel_in_folder, mb(n), folder), None)?;
    if move_src && !same_file(&dest, src) {
        fs::remove_file(src)?;
    }
    Ok(Offloaded { card, external: dest.to_string_lossy().into_owned(), size_mb: mb(n) })
}

/// Absolute path of the real file behind a card.
pub fn resolve_card(v: &Vault, folder: Option<&Path>, card_rel: &str) -> Result<PathBuf> {
    let doc = v.read(card_rel)?;
    let file = str_field(&doc.frontmatter, "file").unwrap_or_else(|| card_target(card_rel)).to_string();
    let Some(folder) = folder else {
        return Err(HubError::NotFound(
            "This file is kept in Google Drive, but no large files folder is set on this computer. Install Google Drive for desktop or pick the folder in Settings > Storage.".into(),
        ));
    };
    let p = folder.join(HUB_SUBDIR).join(file.replace('/', std::path::MAIN_SEPARATOR_STR));
    if !p.exists() {
        return Err(HubError::NotFound(format!(
            "Can't find {} in your Google Drive yet. If you just added it on another computer, wait for Drive to finish syncing.",
            p.display()
        )));
    }
    Ok(p)
}

/// Safety net run before each sync: any new or changed file over 50 MB that
/// was put straight into the local folder is moved to the large files folder
/// (with a card left behind). Without a folder, it is returned in `skipped`
/// and left out of the commit, so the upload to GitHub never fails on it.
pub fn sweep(v: &Vault, folder: Option<&Path>, changed: &[String]) -> (Vec<Offloaded>, Vec<String>) {
    let mut moved = Vec::new();
    let mut skipped = Vec::new();
    for rel in changed {
        let Ok(abs) = v.abs(rel) else { continue };
        let Ok(meta) = fs::metadata(&abs) else { continue };
        if !meta.is_file() || !too_big(meta.len()) {
            continue;
        }
        match folder {
            Some(f) => match offload(v, f, rel, &abs, true) {
                Ok(o) => moved.push(o),
                Err(_) => skipped.push(rel.clone()),
            },
            None => skipped.push(rel.clone()),
        }
    }
    (moved, skipped)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn big_file(dir: &Path, name: &str) -> PathBuf {
        let p = dir.join(name);
        let f = fs::File::create(&p).unwrap();
        f.set_len(MAX_BYTES + 1024).unwrap();
        p
    }

    #[test]
    fn offload_copies_and_leaves_a_card() {
        let hub = tempfile::tempdir().unwrap();
        let drive = tempfile::tempdir().unwrap();
        let src_dir = tempfile::tempdir().unwrap();
        let v = Vault::new(hub.path());
        let src = big_file(src_dir.path(), "Big.docx");
        let o = offload(&v, drive.path(), "03-study/MM/Big/Big.docx", &src, false).unwrap();
        assert_eq!(o.card, "03-study/MM/Big/Big.docx.cloud.md");
        assert!(src.exists(), "import copies, never moves");
        let real = resolve_card(&v, Some(drive.path()), &o.card).unwrap();
        assert_eq!(fs::metadata(&real).unwrap().len(), MAX_BYTES + 1024);
        assert!(real.starts_with(drive.path().join(HUB_SUBDIR)));
        assert!(!v.abs("03-study/MM/Big/Big.docx").unwrap().exists());
    }

    #[test]
    fn sweep_moves_big_files_out_of_the_repo() {
        let hub = tempfile::tempdir().unwrap();
        let drive = tempfile::tempdir().unwrap();
        let v = Vault::new(hub.path());
        fs::create_dir_all(hub.path().join("08-books")).unwrap();
        big_file(&hub.path().join("08-books"), "Huge.pdf");
        fs::write(hub.path().join("08-books/small.md"), "hi").unwrap();
        let changed = vec!["08-books/Huge.pdf".to_string(), "08-books/small.md".to_string()];
        let (moved, skipped) = sweep(&v, Some(drive.path()), &changed);
        assert_eq!(moved.len(), 1);
        assert!(skipped.is_empty());
        assert!(!hub.path().join("08-books/Huge.pdf").exists());
        assert!(hub.path().join("08-books/Huge.pdf.cloud.md").exists());
        assert!(drive.path().join(HUB_SUBDIR).join("08-books").join("Huge.pdf").exists());

        big_file(&hub.path().join("08-books"), "Other.pdf");
        let (moved, skipped) = sweep(&v, None, &["08-books/Other.pdf".to_string()]);
        assert!(moved.is_empty());
        assert_eq!(skipped, vec!["08-books/Other.pdf".to_string()]);
        assert!(hub.path().join("08-books/Other.pdf").exists(), "never deleted without a copy");
    }
}
