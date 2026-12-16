//! Conflict resolver backend (spec 8.3): Keep mine / Keep theirs / Keep both / merged text.
use crate::error::{HubError, Result};
use crate::vault::{conflict_original, Vault};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
pub struct Conflict {
    /// The file at its normal path (holds the GitHub version).
    pub path: String,
    /// The copy holding your local version.
    pub copy: String,
    /// Word/images/PDFs can't be diffed side by side; show "open both" instead.
    pub is_text: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "choice", rename_all = "snake_case")]
pub enum Resolution {
    KeepMine,
    KeepTheirs,
    /// Keep both files: the copy is renamed to "<name> (mine).ext".
    KeepBoth,
    /// Write this text to the original path and drop the copy (text files only).
    Merged { text: String },
}

fn is_text(path: &str) -> bool {
    let p = path.to_lowercase();
    [".md", ".txt", ".excalidraw", ".json", ".csv"].iter().any(|e| p.ends_with(e))
}

pub fn list(copies: &[String]) -> Vec<Conflict> {
    copies
        .iter()
        .filter_map(|c| conflict_original(c).map(|o| Conflict { is_text: is_text(&o), path: o, copy: c.clone() }))
        .collect()
}

/// Apply a choice. The next sync commits the result (the runner is notified by the watcher).
pub fn resolve(v: &Vault, copy: &str, how: Resolution) -> Result<String> {
    let original = conflict_original(copy).ok_or_else(|| HubError::Invalid(format!("{copy} is not a conflict copy")))?;
    if !v.exists(copy) {
        return Err(HubError::NotFound(format!("{copy} no longer exists")));
    }
    match how {
        Resolution::KeepMine => {
            let bytes = std::fs::read(v.abs(copy)?)?;
            v.write_bytes(&original, &bytes, None)?;
            std::fs::remove_file(v.abs(copy)?)?;
            Ok(original)
        }
        Resolution::KeepTheirs => {
            std::fs::remove_file(v.abs(copy)?)?;
            Ok(original)
        }
        Resolution::KeepBoth => {
            let p = v.abs(&original)?;
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("file").to_string();
            let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("").to_string();
            let target = crate::paths::unique_path(p.parent().unwrap(), &format!("{stem} (mine)"), &ext, " ");
            let rel = v.rel(&target);
            v.rename(copy, &rel)?;
            Ok(rel)
        }
        Resolution::Merged { text } => {
            if !is_text(&original) {
                return Err(HubError::Invalid("Only text files can be merged here; open both files instead".into()));
            }
            v.write_text(&original, &text, None)?;
            std::fs::remove_file(v.abs(copy)?)?;
            Ok(original)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, Vault) {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path());
        v.write_text("n.md", "theirs", None).unwrap();
        v.write_text("n (conflict 2026-12-13 1853).md", "mine", None).unwrap();
        (d, v)
    }

    #[test]
    fn choices() {
        let (_d, v) = setup();
        let l = list(&["n (conflict 2026-12-13 1853).md".to_string()]);
        assert_eq!(l[0].path, "n.md");
        assert!(l[0].is_text);
        resolve(&v, "n (conflict 2026-12-13 1853).md", Resolution::KeepMine).unwrap();
        assert_eq!(v.read("n.md").unwrap().raw, "mine");
        assert!(!v.exists("n (conflict 2026-12-13 1853).md"));

        let (_d, v) = setup();
        resolve(&v, "n (conflict 2026-12-13 1853).md", Resolution::KeepTheirs).unwrap();
        assert_eq!(v.read("n.md").unwrap().raw, "theirs");

        let (_d, v) = setup();
        let kept = resolve(&v, "n (conflict 2026-12-13 1853).md", Resolution::KeepBoth).unwrap();
        assert_eq!(kept, "n (mine).md");
        assert_eq!(v.read("n.md").unwrap().raw, "theirs");

        let (_d, v) = setup();
        resolve(&v, "n (conflict 2026-12-13 1853).md", Resolution::Merged { text: "both".into() }).unwrap();
        assert_eq!(v.read("n.md").unwrap().raw, "both");
        let r: Resolution = serde_json::from_str(r#"{"choice":"keep_both"}"#).unwrap();
        assert!(matches!(r, Resolution::KeepBoth));
    }
}
