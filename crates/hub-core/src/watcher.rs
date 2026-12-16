//! Watches the data folder for edits made outside the app (Word, Notepad,
//! Obsidian, Explorer) and for the app's own saves, batching events so a Word
//! save (temp file, rename, lock file) arrives as one change.
use crate::error::Result;
use crate::paths::{is_noise, to_rel};
use crate::vault::Vault;
use notify::{RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};

pub const SETTLE: Duration = Duration::from_millis(400);

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct FsBatch {
    /// Every changed path (feeds the sync debounce and the search index).
    pub changed: Vec<String>,
    /// The subset changed by other programs: open tabs should reload these.
    pub external: Vec<String>,
}

pub struct FsWatcher {
    _watcher: notify::RecommendedWatcher,
    _thread: std::thread::JoinHandle<()>,
}

pub fn watch(vault: Arc<Vault>, on_batch: impl Fn(FsBatch) + Send + 'static) -> Result<FsWatcher> {
    let root: PathBuf = vault.root().to_path_buf();
    let (tx, rx) = mpsc::channel::<PathBuf>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            if matches!(ev.kind, notify::EventKind::Access(_)) {
                return;
            }
            for p in ev.paths {
                let _ = tx.send(p);
            }
        }
    })
    .map_err(|e| crate::HubError::Sync(format!("File watcher failed to start: {e}")))?;
    watcher
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|e| crate::HubError::Sync(format!("File watcher failed to start: {e}")))?;

    let thread = std::thread::Builder::new()
        .name("hub-watch".into())
        .spawn(move || {
            let repo = git2::Repository::open(&root).ok();
            let mut pending: BTreeSet<String> = BTreeSet::new();
            let mut last = Instant::now();
            loop {
                let timeout = if pending.is_empty() { Duration::from_secs(3600) } else { SETTLE.saturating_sub(last.elapsed()) };
                match rx.recv_timeout(timeout) {
                    Ok(p) => {
                        let Some(rel) = to_rel(&root, &p) else { continue };
                        if rel.is_empty() || is_noise(&rel) || p.is_dir() {
                            continue;
                        }
                        if let Some(r) = &repo {
                            if r.is_path_ignored(&rel).unwrap_or(false) {
                                continue;
                            }
                        }
                        pending.insert(rel);
                        last = Instant::now();
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {
                        if pending.is_empty() || last.elapsed() < SETTLE {
                            continue;
                        }
                        let changed: Vec<String> = std::mem::take(&mut pending).into_iter().collect();
                        let external = changed.iter().filter(|r| !vault.is_own_write(r)).cloned().collect();
                        on_batch(FsBatch { changed, external });
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => return,
                }
            }
        })
        .expect("spawn watcher thread");
    Ok(FsWatcher { _watcher: watcher, _thread: thread })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_external_edits_and_skips_word_temp_files() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        git2::Repository::init(&root).unwrap();
        let v = Arc::new(Vault::new(&root));
        crate::seed::ensure_structure(&v).unwrap();
        let (tx, rx) = mpsc::channel();
        let _w = watch(v.clone(), move |b| {
            let _ = tx.send(b);
        })
        .unwrap();
        std::thread::sleep(Duration::from_millis(200));
        v.write_text("04-sap-notes/1.md", "app save", None).unwrap();
        std::fs::write(root.join("04-sap-notes/2.md"), "notepad").unwrap();
        std::fs::write(root.join("04-sap-notes/~$lock.docx"), "lock").unwrap();
        std::fs::write(root.join("04-sap-notes/~WRL0001.tmp"), "tmp").unwrap();
        let mut changed = BTreeSet::new();
        let mut external = BTreeSet::new();
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(5) && !changed.contains("04-sap-notes/2.md") {
            if let Ok(b) = rx.recv_timeout(Duration::from_millis(200)) {
                changed.extend(b.changed);
                external.extend(b.external);
            }
        }
        assert!(changed.contains("04-sap-notes/1.md"), "{changed:?}");
        assert!(changed.contains("04-sap-notes/2.md"));
        assert!(external.contains("04-sap-notes/2.md"));
        assert!(!external.contains("04-sap-notes/1.md"), "own save is not external");
        assert!(!changed.iter().any(|c| c.contains("~")), "{changed:?}");
    }
}
