//! When to sync (spec 8.2): commit + push `push_delay` after the last change,
//! pull every `pull_interval`, retry with back-off 5 s, 15 s, 60 s, then every 2 min.
//! Pure timing logic, no threads, so it is unit-testable.
use std::time::{Duration, Instant};

pub const BACKOFF: &[u64] = &[5, 15, 60, 120];

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SyncConfig {
    pub auto_sync: bool,
    pub push_delay: Duration,
    pub pull_interval: Duration,
}

impl Default for SyncConfig {
    fn default() -> Self {
        SyncConfig { auto_sync: true, push_delay: Duration::from_secs(5), pull_interval: Duration::from_secs(60) }
    }
}

impl SyncConfig {
    pub fn from_settings(fm: &serde_json::Value) -> Self {
        let d = SyncConfig::default();
        SyncConfig {
            auto_sync: fm["auto_sync"].as_bool().unwrap_or(d.auto_sync),
            push_delay: fm["push_delay_s"].as_u64().map(Duration::from_secs).unwrap_or(d.push_delay),
            pull_interval: fm["pull_interval_s"].as_u64().map(Duration::from_secs).unwrap_or(d.pull_interval),
        }
    }
}

#[derive(Debug, Clone)]
pub struct Schedule {
    pub cfg: SyncConfig,
    last_change: Option<Instant>,
    next_pull: Instant,
    retry_at: Option<Instant>,
    failures: u32,
}

pub fn backoff(failures: u32) -> Duration {
    let i = (failures.max(1) - 1) as usize;
    Duration::from_secs(*BACKOFF.get(i).unwrap_or(BACKOFF.last().unwrap()))
}

impl Schedule {
    /// A new schedule pulls straight away (spec: "on app start").
    pub fn new(cfg: SyncConfig, now: Instant) -> Self {
        Schedule { cfg, last_change: None, next_pull: now, retry_at: None, failures: 0 }
    }

    pub fn on_change(&mut self, now: Instant) {
        self.last_change = Some(now);
    }

    pub fn set_config(&mut self, cfg: SyncConfig, now: Instant) {
        self.cfg = cfg;
        self.next_pull = self.next_pull.min(now + cfg.pull_interval);
    }

    /// Pull now (unlock, connectivity back).
    pub fn poke(&mut self, now: Instant) {
        self.next_pull = now;
        self.retry_at = None;
    }

    pub fn next_deadline(&self) -> Option<Instant> {
        if !self.cfg.auto_sync {
            return None;
        }
        let mut d = self.next_pull;
        if let Some(c) = self.last_change {
            d = d.min(c + self.cfg.push_delay);
        }
        if let Some(r) = self.retry_at {
            d = d.min(r);
        }
        Some(d)
    }

    pub fn is_due(&self, now: Instant) -> bool {
        self.next_deadline().map(|d| now >= d).unwrap_or(false)
    }

    pub fn pending_change(&self) -> bool {
        self.last_change.is_some()
    }

    /// Call after a sync that started at `started`. Changes made during the run stay pending.
    pub fn on_done(&mut self, started: Instant, now: Instant, ok: bool) {
        if self.last_change.map(|c| c <= started).unwrap_or(false) && ok {
            self.last_change = None;
        }
        self.next_pull = now + self.cfg.pull_interval;
        if ok {
            self.failures = 0;
            self.retry_at = None;
        } else {
            self.failures += 1;
            let b = backoff(self.failures);
            self.retry_at = Some(now + b);
            // Don't let a pending edit hammer a dead network faster than the back-off.
            if let Some(c) = self.last_change {
                if c + self.cfg.push_delay < now + b {
                    self.last_change = Some(now + b - self.cfg.push_delay);
                }
            }
        }
    }

    pub fn failures(&self) -> u32 {
        self.failures
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(n: u64) -> Duration {
        Duration::from_secs(n)
    }

    #[test]
    fn debounced_push_and_periodic_pull() {
        let t0 = Instant::now();
        let mut sc = Schedule::new(SyncConfig::default(), t0);
        assert!(sc.is_due(t0), "pulls on start");
        sc.on_done(t0, t0, true);
        assert!(!sc.is_due(t0 + s(30)));
        assert!(sc.is_due(t0 + s(60)));
        sc.on_change(t0 + s(10));
        sc.on_change(t0 + s(12)); // still typing
        assert!(!sc.is_due(t0 + s(16)));
        assert!(sc.is_due(t0 + s(17)));
        assert_eq!(sc.next_deadline(), Some(t0 + s(17)));
    }

    #[test]
    fn edits_during_sync_stay_pending() {
        let t0 = Instant::now();
        let mut sc = Schedule::new(SyncConfig::default(), t0);
        sc.on_change(t0);
        let started = t0 + s(5);
        sc.on_change(t0 + s(6));
        sc.on_done(started, t0 + s(7), true);
        assert!(sc.pending_change());
        assert!(sc.is_due(t0 + s(11)));
    }

    #[test]
    fn offline_backoff() {
        assert_eq!(backoff(1), s(5));
        assert_eq!(backoff(2), s(15));
        assert_eq!(backoff(3), s(60));
        assert_eq!(backoff(4), s(120));
        assert_eq!(backoff(9), s(120));
        let t0 = Instant::now();
        let mut sc = Schedule::new(SyncConfig::default(), t0);
        sc.on_change(t0);
        sc.on_done(t0, t0 + s(5), false);
        assert!(!sc.is_due(t0 + s(9)));
        assert!(sc.is_due(t0 + s(10)));
        sc.on_done(t0 + s(10), t0 + s(10), false);
        assert!(!sc.is_due(t0 + s(24)));
        assert!(sc.is_due(t0 + s(25)));
        sc.poke(t0 + s(26));
        assert!(sc.is_due(t0 + s(26)));
    }

    #[test]
    fn auto_sync_off() {
        let t0 = Instant::now();
        let mut sc = Schedule::new(SyncConfig { auto_sync: false, ..Default::default() }, t0);
        sc.on_change(t0);
        assert!(!sc.is_due(t0 + s(100)));
        assert_eq!(sc.next_deadline(), None);
    }
}
