//! What the Sync panel and the top-bar chip show (spec 8.4). Persisted so the
//! status and "last synced" time survive a restart.
use crate::vault::write_atomic;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const HISTORY_LEN: usize = 20;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum SyncState {
    /// Never synced on this device.
    #[default]
    Idle,
    Syncing,
    Synced,
    Failed,
    Waiting,
    Conflict,
}

/// Plain-language error classes (spec 8.4).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ErrorKind {
    NoInternet,
    TokenInvalid,
    RepoNotFound,
    FileTooLarge,
    DiskFull,
    MergeConflict,
    NotConfigured,
    Other,
}

impl ErrorKind {
    pub fn text(self) -> &'static str {
        match self {
            ErrorKind::NoInternet => "no internet connection",
            ErrorKind::TokenInvalid => "GitHub token expired or invalid",
            ErrorKind::RepoNotFound => "data repo not found on GitHub",
            ErrorKind::FileTooLarge => "a file is too large for GitHub",
            ErrorKind::DiskFull => "the disk is full",
            ErrorKind::MergeConflict => "a merge conflict needs your choice",
            ErrorKind::NotConfigured => "no GitHub repo connected",
            ErrorKind::Other => "something went wrong",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct SyncStatus {
    pub state: SyncState,
    /// Ready-to-show text, e.g. "Last synced 18:53 today · all files up to date".
    pub message: String,
    /// Expandable technical detail for failures (never contains secrets).
    pub detail: Option<String>,
    pub error_kind: Option<ErrorKind>,
    pub last_synced_at: Option<String>,
    pub last_attempt_at: Option<String>,
    /// Files changed locally and not yet on GitHub.
    pub pending_changes: usize,
    /// Conflict copies waiting for "Keep mine / Keep theirs / Keep both".
    pub conflicts: Vec<String>,
    /// While syncing: files being pulled / pushed. After: totals of the last run.
    pub pulled: usize,
    pub pushed: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct HistoryEntry {
    pub at: String,
    pub result: SyncState,
    pub trigger: String,
    pub pulled: usize,
    pub pushed: usize,
    pub duration_ms: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Persisted {
    pub status: SyncStatus,
    pub history: Vec<HistoryEntry>,
}

pub struct StatusStore {
    path: PathBuf,
}

impl StatusStore {
    pub fn new(app_dir: &Path) -> Self {
        StatusStore { path: app_dir.join("sync-state.json") }
    }

    pub fn load(&self) -> Persisted {
        let mut p: Persisted = std::fs::read_to_string(&self.path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        if p.status.state == SyncState::Syncing {
            // The app closed mid-sync; the next cycle resumes.
            p.status.state = SyncState::Waiting;
            p.status.message = "Sync was interrupted · will resume".into();
        }
        p
    }

    pub fn save(&self, p: &Persisted) {
        if let Ok(json) = serde_json::to_string_pretty(p) {
            let _ = write_atomic(&self.path, json.as_bytes());
        }
    }
}

pub fn push_history(h: &mut Vec<HistoryEntry>, e: HistoryEntry) {
    h.insert(0, e);
    h.truncate(HISTORY_LEN);
}

/// Classify a failure into a plain-language bucket.
pub fn classify(err: &crate::HubError) -> ErrorKind {
    use crate::HubError as H;
    match err {
        H::TooLarge(_) => return ErrorKind::FileTooLarge,
        H::Io(e) if e.raw_os_error() == Some(28) || e.raw_os_error() == Some(112) => return ErrorKind::DiskFull,
        _ => {}
    }
    let msg = err.to_string().to_lowercase();
    if let H::Git(g) = err {
        if g.code() == git2::ErrorCode::Auth {
            return ErrorKind::TokenInvalid;
        }
        if matches!(g.class(), git2::ErrorClass::Net | git2::ErrorClass::Ssl) && !msg.contains("404") && !msg.contains("401") && !msg.contains("403") {
            return ErrorKind::NoInternet;
        }
    }
    let any = |ks: &[&str]| ks.iter().any(|k| msg.contains(k));
    if msg.contains("not configured") {
        return ErrorKind::NotConfigured;
    }
    if any(&["401", "403", "authentication", "credentials", "token"]) {
        ErrorKind::TokenInvalid
    } else if any(&["404", "repository not found", "not found"]) {
        ErrorKind::RepoNotFound
    } else if any(&["gh001", "too large", "exceeds"]) {
        ErrorKind::FileTooLarge
    } else if any(&["no space", "disk full", "enospc"]) {
        ErrorKind::DiskFull
    } else if any(&["resolve", "connect", "timed out", "timeout", "network", "unreachable", "refused", "offline", "dns"]) {
        ErrorKind::NoInternet
    } else if msg.contains("conflict") {
        ErrorKind::MergeConflict
    } else {
        ErrorKind::Other
    }
}

/// "18:53 today", "18:53 yesterday" or "13 Dec 18:53".
pub fn friendly_time(t: chrono::DateTime<chrono::Local>, now: chrono::DateTime<chrono::Local>, h24: bool) -> String {
    let clock = if h24 { t.format("%H:%M").to_string() } else { t.format("%-I:%M %p").to_string() };
    let days = (now.date_naive() - t.date_naive()).num_days();
    match days {
        0 => format!("{clock} today"),
        1 => format!("{clock} yesterday"),
        _ => format!("{} {clock}", t.format("%-d %b")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::HubError;

    #[test]
    fn error_classes() {
        let e = HubError::Git(git2::Error::new(git2::ErrorCode::GenericError, git2::ErrorClass::Net, "failed to connect to github.com: Connection refused"));
        assert_eq!(classify(&e), ErrorKind::NoInternet);
        let e = HubError::Git(git2::Error::new(git2::ErrorCode::Auth, git2::ErrorClass::Http, "authentication failed (401)"));
        assert_eq!(classify(&e), ErrorKind::TokenInvalid);
        let e = HubError::Git(git2::Error::new(git2::ErrorCode::GenericError, git2::ErrorClass::Http, "unexpected http status code: 404"));
        assert_eq!(classify(&e), ErrorKind::RepoNotFound);
        let e = HubError::Sync("remote: error: GH001: Large files detected".into());
        assert_eq!(classify(&e), ErrorKind::FileTooLarge);
        let e = HubError::Io(std::io::Error::from_raw_os_error(28));
        assert_eq!(classify(&e), ErrorKind::DiskFull);
    }

    #[test]
    fn history_is_capped_and_persisted() {
        let d = tempfile::tempdir().unwrap();
        let store = StatusStore::new(d.path());
        let mut p = Persisted::default();
        for i in 0..25 {
            push_history(&mut p.history, HistoryEntry { at: i.to_string(), result: SyncState::Synced, trigger: "auto".into(), pulled: 0, pushed: i, duration_ms: 1, error: None });
        }
        assert_eq!(p.history.len(), 20);
        assert_eq!(p.history[0].pushed, 24);
        p.status.state = SyncState::Syncing;
        p.status.last_synced_at = Some("2026-12-13T18:53:00+05:30".into());
        store.save(&p);
        let back = store.load();
        assert_eq!(back.history.len(), 20);
        assert_eq!(back.status.state, SyncState::Waiting);
        assert_eq!(back.status.last_synced_at.as_deref(), Some("2026-12-13T18:53:00+05:30"));
    }

    #[test]
    fn times() {
        use chrono::TimeZone;
        let now = chrono::Local.with_ymd_and_hms(2026, 12, 13, 20, 0, 0).unwrap();
        let t = chrono::Local.with_ymd_and_hms(2026, 12, 13, 18, 53, 0).unwrap();
        assert_eq!(friendly_time(t, now, true), "18:53 today");
        assert_eq!(friendly_time(t, now, false), "6:53 PM today");
        let y = chrono::Local.with_ymd_and_hms(2026, 12, 12, 18, 53, 0).unwrap();
        assert_eq!(friendly_time(y, now, true), "18:53 yesterday");
    }
}
