//! GitHub REST checks for the first-run wizard and Settings > GitHub
//! ("test connection", and proving ownership for a PIN reset).
use crate::error::{HubError, Result};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct RepoCheck {
    pub full_name: String,
    pub private: bool,
    pub default_branch: String,
    pub can_push: bool,
}

/// Check that `token` can reach `owner/name`. Error messages are plain language.
pub fn check_repo(token: &str, repo: &str) -> Result<RepoCheck> {
    check_repo_at("https://api.github.com", token, repo)
}

pub fn check_repo_at(api: &str, token: &str, repo: &str) -> Result<RepoCheck> {
    if !repo.contains('/') || repo.split('/').count() != 2 {
        return Err(HubError::Invalid("Repo must look like owner/name".into()));
    }
    let resp = ureq::get(&format!("{api}/repos/{repo}"))
        .set("Authorization", &format!("Bearer {}", token.trim()))
        .set("Accept", "application/vnd.github+json")
        .set("User-Agent", "sap-learning-hub")
        .set("X-GitHub-Api-Version", "2022-11-28")
        .timeout(std::time::Duration::from_secs(15))
        .call();
    let v: serde_json::Value = match resp {
        Ok(r) => r.into_json()?,
        Err(ureq::Error::Status(401, _)) => return Err(HubError::Sync("GitHub token expired or invalid".into())),
        Err(ureq::Error::Status(403, _)) => return Err(HubError::Sync("This token isn't allowed to read that repo".into())),
        Err(ureq::Error::Status(404, _)) => return Err(HubError::Sync(format!("Repo {repo} not found, or the token can't see it"))),
        Err(ureq::Error::Status(code, _)) => return Err(HubError::Sync(format!("GitHub answered {code}"))),
        Err(ureq::Error::Transport(_)) => return Err(HubError::Sync("No internet connection".into())),
    };
    Ok(RepoCheck {
        full_name: v["full_name"].as_str().unwrap_or(repo).to_string(),
        private: v["private"].as_bool().unwrap_or(false),
        default_branch: v["default_branch"].as_str().unwrap_or("main").to_string(),
        can_push: v["permissions"]["push"].as_bool().unwrap_or(false),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_bad_repo_names() {
        assert!(check_repo_at("http://127.0.0.1:9", "t", "nope").is_err());
        let e = check_repo_at("http://127.0.0.1:9", "t", "a/b").unwrap_err();
        assert_eq!(e.to_string(), "No internet connection");
    }
}
