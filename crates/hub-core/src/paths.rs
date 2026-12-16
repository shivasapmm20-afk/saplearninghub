//! File-name rules (spec section 5) and safe path resolution inside the data folder.
use crate::error::{HubError, Result};
use std::path::{Component, Path, PathBuf};

const ILLEGAL: &[char] = &['<', '>', ':', '"', '/', '\\', '|', '?', '*'];
const RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// kebab-case slug: "Account Determination (OBYC)" -> "account-determination-obyc".
pub fn slugify(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut dash = false;
    for c in input.chars() {
        if c.is_alphanumeric() {
            for l in c.to_lowercase() {
                out.push(l);
            }
            dash = false;
        } else if !out.is_empty() && !dash {
            out.push('-');
            dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    if out.is_empty() {
        "untitled".into()
    } else {
        truncate_chars(&out, 80)
    }
}

/// Human file name (chapter documents): strips characters Windows forbids,
/// collapses whitespace, trims trailing dots/spaces and avoids reserved names.
pub fn sanitize_file_name(input: &str) -> String {
    let cleaned: String = input
        .chars()
        .filter(|c| !ILLEGAL.contains(c) && !c.is_control())
        .collect();
    let mut s = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    while s.ends_with('.') || s.ends_with(' ') {
        s.pop();
    }
    while s.starts_with('.') {
        s.remove(0);
    }
    if s.is_empty() {
        return "Untitled".into();
    }
    if RESERVED.iter().any(|r| r.eq_ignore_ascii_case(&s)) {
        s.push('_');
    }
    truncate_chars(&s, 120)
}

fn truncate_chars(s: &str, max: usize) -> String {
    s.chars().take(max).collect::<String>().trim_end_matches(['-', ' ']).to_string()
}

/// Normalise a front-end supplied relative path ("03-study/x/y.md") and make sure
/// it stays inside `root` and never touches `.git`.
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf> {
    let rel = rel.replace('\\', "/");
    let rel = rel.trim_start_matches("./");
    if rel.is_empty() {
        return Ok(root.to_path_buf());
    }
    let p = Path::new(rel);
    let mut out = root.to_path_buf();
    for comp in p.components() {
        match comp {
            Component::Normal(seg) => {
                if seg == ".git" {
                    return Err(HubError::Invalid("Paths inside .git are not allowed".into()));
                }
                out.push(seg);
            }
            Component::CurDir => {}
            _ => return Err(HubError::Invalid(format!("Path not allowed: {rel}"))),
        }
    }
    Ok(out)
}

/// Relative path with forward slashes, as used in the API and in Git.
pub fn to_rel(root: &Path, abs: &Path) -> Option<String> {
    let r = abs.strip_prefix(root).ok()?;
    let parts: Vec<String> = r
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    Some(parts.join("/"))
}

/// First free path among `stem.ext`, `stem-2.ext`, `stem-3.ext` ...
pub fn unique_path(dir: &Path, stem: &str, ext: &str, sep: &str) -> PathBuf {
    let name = |n: u32| {
        let base = if n == 1 { stem.to_string() } else { format!("{stem}{sep}{n}") };
        if ext.is_empty() { base } else { format!("{base}.{ext}") }
    };
    let mut n = 1;
    loop {
        let p = dir.join(name(n));
        if !p.exists() {
            return p;
        }
        n += 1;
    }
}

/// Files the app and the watcher never treat as user content.
pub fn is_noise(rel: &str) -> bool {
    let name = rel.rsplit('/').next().unwrap_or(rel);
    rel.split('/').any(|s| s == ".git")
        || name.ends_with(".tmp")
        || name.starts_with("~$")
        || name.eq_ignore_ascii_case("Thumbs.db")
        || name.eq_ignore_ascii_case("desktop.ini")
        || name == ".DS_Store"
        || is_office_temp(name)
}

/// Word's save dance: it writes `~WRL0001.tmp`/`~WRD0000.tmp` and short-lived files
/// with 8 hex digits and no extension, then renames them over the real file.
fn is_office_temp(name: &str) -> bool {
    (name.len() == 8 && name.chars().all(|c| c.is_ascii_hexdigit()) && name.chars().any(|c| c.is_ascii_digit()))
        || (name.starts_with("~WR") && name.ends_with(".tmp"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slugs() {
        assert_eq!(slugify("Account Determination"), "account-determination");
        assert_eq!(slugify("  GR/IR clearing (MR11)  "), "gr-ir-clearing-mr11");
        assert_eq!(slugify("***"), "untitled");
        assert_eq!(slugify("Über Prüfung"), "über-prüfung");
    }

    #[test]
    fn file_names() {
        assert_eq!(sanitize_file_name("Account Determination"), "Account Determination");
        assert_eq!(sanitize_file_name("GR/IR: what? <now>"), "GRIR what now");
        assert_eq!(sanitize_file_name("con"), "con_");
        assert_eq!(sanitize_file_name("Release strategy..."), "Release strategy");
        assert_eq!(sanitize_file_name("  "), "Untitled");
    }

    #[test]
    fn resolve_blocks_escape() {
        let root = Path::new("/data");
        assert!(resolve(root, "../etc/passwd").is_err());
        assert!(resolve(root, "/etc/passwd").is_err());
        assert!(resolve(root, ".git/config").is_err());
        assert_eq!(resolve(root, "03-study\\a\\b.md").unwrap(), Path::new("/data/03-study/a/b.md"));
    }

    #[test]
    fn noise() {
        assert!(is_noise("03-study/x/.a.md.tmp"));
        assert!(is_noise("~$chapter.docx"));
        assert!(is_noise(".git/HEAD"));
        assert!(!is_noise("03-study/x/a.md"));
        assert!(is_noise("03-study/P/Ch/~$Pricing.docx"));
        assert!(is_noise("03-study/P/Ch/~WRL0001.tmp"));
        assert!(is_noise("03-study/P/Ch/8A3F2C10"));
        assert!(!is_noise("03-study/P/Ch/Pricing.docx"));
        assert!(!is_noise("04-sap-notes/12345678.md"));
    }
}
