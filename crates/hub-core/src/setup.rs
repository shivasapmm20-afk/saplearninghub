//! First run / new machine (spec 4): connect the local folder to the data repo.
use crate::error::{HubError, Result};
use crate::secrets::Secret;
use crate::sync::git::GitRepo;
use crate::vault::Vault;
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
pub struct SetupReport {
    /// "cloned", "opened" (folder already a working copy) or "initialised" (no remote yet).
    pub mode: String,
    /// Files the app created because they were missing (structure, templates, settings).
    pub seeded: Vec<String>,
}

/// Prepare `data_dir` as a working copy of `remote_url` and seed what's missing.
/// Doesn't push; the sync engine does that on its first cycle.
pub fn prepare_data_folder(data_dir: &Path, remote_url: Option<&str>, token: Option<&Secret>) -> Result<SetupReport> {
    let mode;
    if data_dir.join(".git").exists() {
        let repo = GitRepo::open(data_dir)?;
        if let Some(url) = remote_url {
            repo.set_remote(url)?;
        }
        mode = "opened";
    } else {
        let non_empty = std::fs::read_dir(data_dir).map(|mut r| r.next().is_some()).unwrap_or(false);
        if non_empty {
            return Err(HubError::Invalid(format!(
                "{} already has files in it. Choose an empty folder, or the folder that already holds your hub.",
                data_dir.display()
            )));
        }
        match remote_url {
            Some(url) => {
                GitRepo::clone(url, data_dir, token)?;
                mode = "cloned";
            }
            None => {
                GitRepo::init(data_dir, None)?;
                mode = "initialised";
            }
        }
    }
    let vault = Vault::new(data_dir);
    let seeded = crate::seed::ensure_structure(&vault)?;
    Ok(SetupReport { mode: mode.into(), seeded })
}
