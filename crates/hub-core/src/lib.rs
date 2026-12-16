//! Core of the SAP Learning Hub backend. Pure Rust, no Tauri dependency, so
//! every piece is unit-testable with `cargo test`. The Tauri layer in
//! `src-tauri` only wires these functions to commands and events.
pub mod docx;
pub mod error;
pub mod frontmatter;
pub mod github;
pub mod large;
pub mod paths;
pub mod records;
pub mod secrets;
pub mod settings;
pub mod setup;
pub mod sync;
pub mod search;
pub mod seed;
pub mod study;
pub mod templates;
pub mod time;
pub mod vault;
pub mod watcher;

pub use error::{HubError, Result};
