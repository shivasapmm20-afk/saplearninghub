//! Time helpers. All timestamps written to files are local time with offset.
use chrono::{DateTime, Local, SecondsFormat};

pub fn now() -> DateTime<Local> {
    Local::now()
}

/// `2026-12-13T19:07:08+05:30`
pub fn iso(t: DateTime<Local>) -> String {
    t.to_rfc3339_opts(SecondsFormat::Secs, false)
}

pub fn today(t: DateTime<Local>) -> String {
    t.format("%Y-%m-%d").to_string()
}

/// Suffix used for conflict copies: `2026-12-13 1853`.
pub fn conflict_stamp(t: DateTime<Local>) -> String {
    t.format("%Y-%m-%d %H%M").to_string()
}

/// Suffix used for attachments: `20261213-185301`.
pub fn compact_stamp(t: DateTime<Local>) -> String {
    t.format("%Y%m%d-%H%M%S").to_string()
}
