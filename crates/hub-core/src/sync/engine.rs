//! The sync engine: one sync cycle (commit -> fetch -> integrate -> push) with
//! status reporting, plus a background runner driven by `Schedule`.
use super::git::{GitRepo, Integrated, Pushed};
use super::scheduler::{Schedule, SyncConfig};
use super::status::{classify, friendly_time, push_history, ErrorKind, HistoryEntry, Persisted, StatusStore, SyncState, SyncStatus};
use crate::error::{HubError, Result};
use crate::secrets::Secret;
use crate::time;
use crate::vault::is_conflict_copy;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, RwLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const MAX_PUSH_ATTEMPTS: usize = 3;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SyncEvent {
    Status(SyncStatus),
    /// Files changed on disk by a pull: open tabs and the search index should reload them.
    Pulled { paths: Vec<String> },
    /// Big files were moved to Google Drive (`moved`, card paths) or held back (`too_large`).
    LargeFiles { moved: Vec<String>, too_large: Vec<String> },
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct SyncReport {
    pub committed: bool,
    pub pulled: Vec<String>,
    pub pushed: usize,
    pub conflicts: Vec<String>,
    /// Files over 50 MB moved to the large files folder (Google Drive) this cycle.
    pub moved_to_drive: Vec<String>,
    /// Files over 50 MB left out of the upload because no large files folder exists.
    pub too_large: Vec<String>,
}

type Listener = Box<dyn Fn(&SyncEvent) + Send + Sync>;

pub struct SyncEngine {
    root: PathBuf,
    app_dir: PathBuf,
    store: StatusStore,
    state: Mutex<Persisted>,
    running: AtomicBool,
    token: RwLock<Option<Secret>>,
    author: RwLock<String>,
    clock_24h: AtomicBool,
    listener: RwLock<Option<Listener>>,
}

impl SyncEngine {
    pub fn new(root: &Path, app_dir: &Path) -> Arc<SyncEngine> {
        let store = StatusStore::new(app_dir);
        let state = store.load();
        Arc::new(SyncEngine {
            root: root.to_path_buf(),
            app_dir: app_dir.to_path_buf(),
            store,
            state: Mutex::new(state),
            running: AtomicBool::new(false),
            token: RwLock::new(None),
            author: RwLock::new(crate::settings::DEFAULT_NAME.into()),
            clock_24h: AtomicBool::new(true),
            listener: RwLock::new(None),
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn set_token(&self, t: Option<Secret>) {
        *self.token.write().unwrap() = t;
    }
    pub fn set_author(&self, name: &str) {
        *self.author.write().unwrap() = name.to_string();
    }
    pub fn set_clock_24h(&self, v: bool) {
        self.clock_24h.store(v, Ordering::Relaxed);
    }
    pub fn on_event(&self, f: impl Fn(&SyncEvent) + Send + Sync + 'static) {
        *self.listener.write().unwrap() = Some(Box::new(f));
    }

    fn emit(&self, e: SyncEvent) {
        if let Some(l) = self.listener.read().unwrap().as_ref() {
            l(&e);
        }
    }

    pub fn status(&self) -> SyncStatus {
        self.state.lock().unwrap().status.clone()
    }
    pub fn history(&self) -> Vec<HistoryEntry> {
        self.state.lock().unwrap().history.clone()
    }
    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    fn set_status(&self, f: impl FnOnce(&mut SyncStatus)) {
        let snapshot = {
            let mut st = self.state.lock().unwrap();
            f(&mut st.status);
            self.store.save(&st);
            st.status.clone()
        };
        self.emit(SyncEvent::Status(snapshot));
    }

    /// Conflict copies currently in the data folder.
    pub fn conflict_copies(&self) -> Vec<String> {
        let mut out = Vec::new();
        let mut stack = vec![self.root.clone()];
        while let Some(d) = stack.pop() {
            for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                if name == ".git" || name == crate::vault::TRASH_DIR {
                    continue;
                }
                let p = e.path();
                if p.is_dir() {
                    stack.push(p);
                } else if let Some(r) = crate::paths::to_rel(&self.root, &p) {
                    if is_conflict_copy(&r) {
                        out.push(r);
                    }
                }
            }
        }
        out.sort();
        out
    }

    /// Run one full cycle now. Returns an error if a sync is already running
    /// (the "Sync now" button is disabled in that state).
    pub fn sync_now(&self, trigger: &str) -> Result<SyncReport> {
        if self.running.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
            return Err(HubError::Sync("A sync is already running".into()));
        }
        let started = Instant::now();
        let now = time::now();
        self.set_status(|s| {
            s.state = SyncState::Syncing;
            s.message = "Syncing...".into();
            s.detail = None;
            s.error_kind = None;
            s.last_attempt_at = Some(time::iso(now));
        });
        let result = self.cycle();
        let duration_ms = started.elapsed().as_millis() as u64;
        let h24 = self.clock_24h.load(Ordering::Relaxed);
        let conflicts = self.conflict_copies();
        let pending = GitRepo::open(&self.root).and_then(|r| r.pending_files()).map(|p| p.len()).unwrap_or(0);
        let entry = {
            let mut st = self.state.lock().unwrap();
            let s = &mut st.status;
            s.pending_changes = pending;
            s.conflicts = conflicts.clone();
            let entry = match &result {
                Ok(rep) => {
                    s.last_synced_at = Some(time::iso(now));
                    s.pulled = rep.pulled.len();
                    s.pushed = rep.pushed;
                    s.detail = None;
                    s.error_kind = None;
                    if conflicts.is_empty() {
                        s.state = SyncState::Synced;
                        s.message = format!("Last synced {} · all files up to date", friendly_time(now, time::now(), h24));
                    } else {
                        s.state = SyncState::Conflict;
                        s.message = format!("{} file{} need{} your choice", conflicts.len(), if conflicts.len() == 1 { "" } else { "s" }, if conflicts.len() == 1 { "s" } else { "" });
                    }
                    HistoryEntry { at: time::iso(now), result: s.state, trigger: trigger.into(), pulled: rep.pulled.len(), pushed: rep.pushed, duration_ms, error: None }
                }
                Err(e) => {
                    let kind = classify(e);
                    s.error_kind = Some(kind);
                    s.detail = Some(redact(&e.to_string()));
                    if (kind == ErrorKind::NoInternet || kind == ErrorKind::NotConfigured) && pending > 0 {
                        s.state = SyncState::Waiting;
                        let lead = if kind == ErrorKind::NoInternet { "Offline" } else { "Not connected to GitHub" };
                        s.message = format!("{lead} · {pending} change{} waiting to upload", if pending == 1 { "" } else { "s" });
                    } else {
                        s.state = SyncState::Failed;
                        s.message = format!("Sync failed at {}: {}", friendly_time(now, time::now(), h24).replace(" today", ""), kind.text());
                    }
                    HistoryEntry { at: time::iso(now), result: s.state, trigger: trigger.into(), pulled: 0, pushed: 0, duration_ms, error: Some(kind.text().to_string()) }
                }
            };
            push_history(&mut st.history, entry.clone());
            self.store.save(&st);
            entry
        };
        let _ = entry;
        self.emit(SyncEvent::Status(self.status()));
        if let Ok(rep) = &result {
            if !rep.pulled.is_empty() {
                self.emit(SyncEvent::Pulled { paths: rep.pulled.clone() });
            }
            if !rep.moved_to_drive.is_empty() || !rep.too_large.is_empty() {
                self.emit(SyncEvent::LargeFiles { moved: rep.moved_to_drive.clone(), too_large: rep.too_large.clone() });
            }
        }
        self.running.store(false, Ordering::SeqCst);
        result
    }

    /// Big files put straight into the folder go to Google Drive, never to GitHub.
    fn sweep_large(&self, repo: &GitRepo, rep: &mut SyncReport) {
        let Ok(changes) = repo.changes() else { return };
        let changed: Vec<String> = changes
            .into_iter()
            .filter(|(_, d)| !matches!(d, git2::Delta::Deleted))
            .map(|(p, _)| p)
            .collect();
        let folder = crate::settings::DeviceConfig::load(&self.app_dir).large_folder();
        let v = crate::vault::Vault::new(&self.root);
        let (moved, skipped) = crate::large::sweep(&v, folder.as_deref(), &changed);
        rep.moved_to_drive = moved.into_iter().map(|o| o.card).collect();
        rep.too_large = skipped;
    }

    fn cycle(&self) -> Result<SyncReport> {
        let repo = GitRepo::open(&self.root)?;
        let author = self.author.read().unwrap().clone();
        let token = self.token.read().unwrap().clone();
        let mut rep = SyncReport::default();
        self.sweep_large(&repo, &mut rep);
        rep.committed = repo.commit_all(&author)?.is_some();
        if !repo.has_remote() {
            return Err(HubError::Sync("no GitHub repo connected (not configured)".into()));
        }
        let pending_before = repo.pending_files()?.len();
        self.set_status(|s| s.message = format!("Syncing... pushing {pending_before} file{}", if pending_before == 1 { "" } else { "s" }));
        for attempt in 0..MAX_PUSH_ATTEMPTS {
            repo.fetch(token.as_ref())?;
            match repo.integrate(&author)? {
                Integrated::UpToDate => {}
                Integrated::Updated { changed, conflicts } => {
                    for c in changed {
                        if !rep.pulled.contains(&c) {
                            rep.pulled.push(c);
                        }
                    }
                    rep.conflicts.extend(conflicts.into_iter().map(|c| c.copy));
                }
                Integrated::Deferred => {
                    // A file changed while we were syncing; commit it and go round again.
                    repo.commit_all(&author)?;
                    continue;
                }
            }
            let to_push = repo.pending_files()?.len();
            match repo.push(token.as_ref())? {
                Pushed::Ok => {
                    rep.pushed = to_push;
                    break;
                }
                Pushed::NothingToPush => break,
                Pushed::Rejected if attempt + 1 < MAX_PUSH_ATTEMPTS => continue,
                Pushed::Rejected => return Err(HubError::Sync("GitHub kept rejecting the upload; will retry".into())),
            }
        }
        Ok(rep)
    }

    /// Mark the engine as not connected (no remote / no token yet).
    pub fn refresh_pending(&self) {
        let pending = GitRepo::open(&self.root).and_then(|r| r.pending_files()).map(|p| p.len()).unwrap_or(0);
        let conflicts = self.conflict_copies();
        self.set_status(|s| {
            s.pending_changes = pending;
            s.conflicts = conflicts;
        });
    }
}

/// Never let a token or URL credentials leak into status text or logs.
pub fn redact(s: &str) -> String {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let re = RE.get_or_init(|| regex::Regex::new(r"(gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{10,}|https?://[^/@\s]+@)").unwrap());
    re.replace_all(s, "***").into_owned()
}

// ---------------- background runner ----------------

enum Cmd {
    Changed,
    SyncNow,
    Poke,
    Config(SyncConfig),
    Shutdown,
}

/// Owns the background thread. Dropping it stops the thread.
pub struct SyncRunner {
    tx: Sender<Cmd>,
    handle: Option<JoinHandle<()>>,
}

impl SyncRunner {
    pub fn start(engine: Arc<SyncEngine>, cfg: SyncConfig) -> SyncRunner {
        let (tx, rx) = mpsc::channel::<Cmd>();
        let handle = std::thread::Builder::new()
            .name("hub-sync".into())
            .spawn(move || {
                let mut sched = Schedule::new(cfg, Instant::now());
                loop {
                    let now = Instant::now();
                    if sched.is_due(now) {
                        let started = Instant::now();
                        let trigger = if sched.pending_change() { "auto: after edit" } else if sched.failures() > 0 { "auto: retry" } else { "auto: pull" };
                        let ok = engine.sync_now(trigger).is_ok();
                        sched.on_done(started, Instant::now(), ok);
                        // Changes that arrived while syncing were queued in the channel.
                        while let Ok(cmd) = rx.try_recv() {
                            if !apply(&mut sched, cmd, &engine) {
                                return;
                            }
                        }
                        continue;
                    }
                    let wait = sched.next_deadline().map(|d| d.saturating_duration_since(now)).unwrap_or(Duration::from_secs(3600));
                    match rx.recv_timeout(wait) {
                        Ok(cmd) => {
                            if !apply(&mut sched, cmd, &engine) {
                                return;
                            }
                        }
                        Err(RecvTimeoutError::Timeout) => {}
                        Err(RecvTimeoutError::Disconnected) => return,
                    }
                }
            })
            .expect("spawn sync thread");
        SyncRunner { tx, handle: Some(handle) }
    }

    /// A file changed (app save or external edit): commit + push after the debounce.
    pub fn notify_change(&self) {
        let _ = self.tx.send(Cmd::Changed);
    }
    /// "Sync now" from the panel or Ctrl+S, run on the sync thread.
    pub fn request_sync(&self) {
        let _ = self.tx.send(Cmd::SyncNow);
    }
    /// Pull soon (unlock, network back).
    pub fn poke(&self) {
        let _ = self.tx.send(Cmd::Poke);
    }
    pub fn set_config(&self, cfg: SyncConfig) {
        let _ = self.tx.send(Cmd::Config(cfg));
    }
}

fn apply(sched: &mut Schedule, cmd: Cmd, engine: &Arc<SyncEngine>) -> bool {
    let now = Instant::now();
    match cmd {
        Cmd::Changed => {
            sched.on_change(now);
            if !sched.cfg.auto_sync {
                engine.refresh_pending();
            }
        }
        Cmd::SyncNow => {
            let started = Instant::now();
            let ok = engine.sync_now("manual").is_ok();
            sched.on_done(started, Instant::now(), ok);
        }
        Cmd::Poke => sched.poke(now),
        Cmd::Config(c) => sched.set_config(c, now),
        Cmd::Shutdown => return false,
    }
    true
}

impl Drop for SyncRunner {
    fn drop(&mut self) {
        let _ = self.tx.send(Cmd::Shutdown);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_tokens() {
        assert_eq!(redact("auth https://x-access-token:ghp_abcdefghijklmnop@github.com/x"), "auth ***github.com/x");
        assert_eq!(redact("bad github_pat_11ABCDEFGHIJKLMNOP_x"), "bad ***");
    }
}
