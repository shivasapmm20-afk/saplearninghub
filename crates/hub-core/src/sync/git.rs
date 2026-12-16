//! Thin layer over libgit2: commit everything, fetch, integrate remote changes
//! with the "never lose work" conflict rules (spec 8.3), push. No force pushes,
//! no history rewrites, ever.
use crate::error::{HubError, Result};
use crate::secrets::Secret;
use crate::vault::{conflict_copy_path, is_conflict_copy};
use git2::build::CheckoutBuilder;
use git2::{
    Cred, Delta, DiffOptions, FetchOptions, IndexAddOption, IndexEntry, Oid,
    ProxyOptions, PushOptions, RemoteCallbacks, Repository, RepositoryInitOptions, Signature, Status,
    StatusOptions, Tree,
};
use serde::Serialize;
use std::cell::{Cell, RefCell};
use std::path::{Path, PathBuf};

pub const REMOTE: &str = "origin";
pub const DEFAULT_BRANCH: &str = "main";
const IGNORE_RULES: &str = "*.tmp\n~$*\n[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]\nThumbs.db\ndesktop.ini\n.DS_Store\n.obsidian/workspace*\n";

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ConflictCopy {
    /// The original path, now holding the remote version.
    pub path: String,
    /// Where your local version was saved.
    pub copy: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Integrated {
    UpToDate,
    /// Remote commits applied; these files changed on disk.
    Updated { changed: Vec<String>, conflicts: Vec<ConflictCopy> },
    /// The working tree had edits the merge would overwrite; try again after committing them.
    Deferred,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Pushed {
    Ok,
    NothingToPush,
    /// Remote moved on; fetch + integrate and push again.
    Rejected,
}

pub struct GitRepo {
    pub repo: Repository,
    root: PathBuf,
}

fn callbacks<'a>(token: Option<&'a Secret>, tries: &'a Cell<u32>) -> RemoteCallbacks<'a> {
    let mut cb = RemoteCallbacks::new();
    cb.credentials(move |_url, _user, _allowed| {
        tries.set(tries.get() + 1);
        if tries.get() > 2 {
            return Err(git2::Error::new(git2::ErrorCode::Auth, git2::ErrorClass::Http, "authentication failed (401)"));
        }
        match token {
            Some(t) => Cred::userpass_plaintext("x-access-token", t.expose()),
            None => Err(git2::Error::new(git2::ErrorCode::Auth, git2::ErrorClass::Http, "no GitHub token (401)")),
        }
    });
    cb
}

fn fetch_options<'a>(token: Option<&'a Secret>, tries: &'a Cell<u32>) -> FetchOptions<'a> {
    let mut proxy = ProxyOptions::new();
    proxy.auto();
    let mut fo = FetchOptions::new();
    fo.remote_callbacks(callbacks(token, tries)).proxy_options(proxy);
    fo
}

impl GitRepo {
    pub fn open(root: &Path) -> Result<GitRepo> {
        let repo = Repository::open(root)?;
        repo.add_ignore_rule(IGNORE_RULES)?;
        Ok(GitRepo { repo, root: root.to_path_buf() })
    }

    /// New repository with `main` as the first branch and an optional `origin`.
    pub fn init(root: &Path, remote_url: Option<&str>) -> Result<GitRepo> {
        std::fs::create_dir_all(root)?;
        let mut opts = RepositoryInitOptions::new();
        opts.initial_head(DEFAULT_BRANCH);
        let repo = Repository::init_opts(root, &opts)?;
        if let Some(url) = remote_url {
            repo.remote(REMOTE, url)?;
        }
        drop(repo);
        Self::open(root)
    }

    /// Clone the data repo. An empty remote gives an empty working copy on `main`.
    pub fn clone(url: &str, root: &Path, token: Option<&Secret>) -> Result<GitRepo> {
        let tries = Cell::new(0);
        let mut builder = git2::build::RepoBuilder::new();
        builder.fetch_options(fetch_options(token, &tries));
        let repo = builder.clone(url, root)?;
        if repo.head().is_err() {
            repo.set_head(&format!("refs/heads/{DEFAULT_BRANCH}"))?;
        }
        drop(repo);
        Self::open(root)
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn has_remote(&self) -> bool {
        self.repo.find_remote(REMOTE).is_ok()
    }

    pub fn set_remote(&self, url: &str) -> Result<()> {
        if self.repo.find_remote(REMOTE).is_ok() {
            self.repo.remote_set_url(REMOTE, url)?;
        } else {
            self.repo.remote(REMOTE, url)?;
        }
        Ok(())
    }

    pub fn branch(&self) -> String {
        match self.repo.head() {
            Ok(h) => h.shorthand().unwrap_or(DEFAULT_BRANCH).to_string(),
            Err(_) => self
                .repo
                .find_reference("HEAD")
                .ok()
                .and_then(|r| r.symbolic_target().ok().flatten().map(|s| s.trim_start_matches("refs/heads/").to_string()))
                .unwrap_or_else(|| DEFAULT_BRANCH.into()),
        }
    }

    fn head_commit(&self) -> Option<git2::Commit<'_>> {
        self.repo.head().ok().and_then(|h| h.peel_to_commit().ok())
    }

    fn remote_ref(&self) -> String {
        format!("refs/remotes/{REMOTE}/{}", self.branch())
    }

    fn remote_commit(&self) -> Option<git2::Commit<'_>> {
        self.repo.find_reference(&self.remote_ref()).ok().and_then(|r| r.peel_to_commit().ok())
    }

    /// Uncommitted changes (respects .gitignore), as (path, delta).
    pub fn changes(&self) -> Result<Vec<(String, Delta)>> {
        let mut opts = StatusOptions::new();
        opts.include_untracked(true).recurse_untracked_dirs(true).include_ignored(false).renames_head_to_index(false);
        let st = self.repo.statuses(Some(&mut opts))?;
        let mut out = Vec::new();
        for e in st.iter() {
            let s = e.status();
            let Ok(p) = e.path() else { continue };
            let d = if s.intersects(Status::WT_NEW | Status::INDEX_NEW) {
                Delta::Added
            } else if s.intersects(Status::WT_DELETED | Status::INDEX_DELETED) {
                Delta::Deleted
            } else if s.intersects(Status::WT_RENAMED | Status::INDEX_RENAMED) {
                Delta::Renamed
            } else if s.is_conflicted() {
                Delta::Conflicted
            } else {
                Delta::Modified
            };
            out.push((p.to_string(), d));
        }
        Ok(out)
    }

    fn signature(&self, name: &str) -> Result<Signature<'static>> {
        let email = self
            .repo
            .config()
            .ok()
            .and_then(|c| c.get_string("user.email").ok())
            .unwrap_or_else(|| "sap-learning-hub@users.noreply.github.com".into());
        Ok(Signature::now(name, &email)?)
    }

    /// Stage everything and commit. Returns the files in the commit, or None if nothing changed.
    pub fn commit_all(&self, author: &str) -> Result<Option<(Oid, Vec<(String, Delta)>)>> {
        let changes = self.changes()?;
        if changes.is_empty() {
            return Ok(None);
        }
        let mut index = self.repo.index()?;
        // Never stage a file GitHub would refuse (over 50 MB); the engine moves
        // those to the large files folder first, this is the last safety net.
        let root = self.root().to_path_buf();
        let mut skip_big = |p: &Path, _: &[u8]| -> i32 {
            match std::fs::metadata(root.join(p)) {
                Ok(m) if m.is_file() && crate::large::too_big(m.len()) => 1,
                _ => 0,
            }
        };
        index.add_all(["*"].iter(), IndexAddOption::DEFAULT, Some(&mut skip_big))?;
        index.update_all(["*"].iter(), Some(&mut skip_big))?;
        index.write()?;
        let tree_id = index.write_tree()?;
        let parent = self.head_commit();
        if let Some(p) = &parent {
            if p.tree_id() == tree_id {
                return Ok(None);
            }
        }
        let tree = self.repo.find_tree(tree_id)?;
        let sig = self.signature(author)?;
        let msg = commit_message(&changes);
        let parents: Vec<&git2::Commit> = parent.iter().collect();
        let oid = self.repo.commit(Some("HEAD"), &sig, &sig, &msg, &tree, &parents)?;
        Ok(Some((oid, changes)))
    }

    pub fn fetch(&self, token: Option<&Secret>) -> Result<()> {
        let mut remote = self.repo.find_remote(REMOTE)?;
        let tries = Cell::new(0);
        let mut fo = fetch_options(token, &tries);
        let branch = self.branch();
        let spec = format!("+refs/heads/{branch}:refs/remotes/{REMOTE}/{branch}");
        remote.fetch(&[spec.as_str()], Some(&mut fo), None)?;
        Ok(())
    }

    /// Bring the fetched remote branch into the local branch.
    pub fn integrate(&self, author: &str) -> Result<Integrated> {
        let Some(remote) = self.remote_commit() else { return Ok(Integrated::UpToDate) };
        let branch_ref = format!("refs/heads/{}", self.branch());
        let Some(local) = self.head_commit() else {
            // Nothing committed locally yet: adopt the remote branch.
            let tree = remote.tree()?;
            if self.repo.checkout_tree(tree.as_object(), Some(CheckoutBuilder::new().safe())).is_err() {
                return Ok(Integrated::Deferred);
            }
            self.repo.reference(&branch_ref, remote.id(), true, "sync: adopt remote")?;
            self.repo.set_head(&branch_ref)?;
            let changed = diff_paths(&self.repo, None, Some(&tree))?;
            return Ok(Integrated::Updated { changed, conflicts: vec![] });
        };
        if local.id() == remote.id() || self.repo.graph_descendant_of(local.id(), remote.id())? {
            return Ok(Integrated::UpToDate);
        }
        let local_tree = local.tree()?;
        if self.repo.graph_descendant_of(remote.id(), local.id())? {
            // Fast-forward.
            let tree = remote.tree()?;
            if self.repo.checkout_tree(tree.as_object(), Some(CheckoutBuilder::new().safe())).is_err() {
                return Ok(Integrated::Deferred);
            }
            self.repo.reference(&branch_ref, remote.id(), true, "sync: fast-forward")?;
            let changed = diff_paths(&self.repo, Some(&local_tree), Some(&tree))?;
            return Ok(Integrated::Updated { changed, conflicts: vec![] });
        }

        // True merge.
        let mut idx = self.repo.merge_commits(&local, &remote, None)?;
        let mut conflicts = Vec::new();
        if idx.has_conflicts() {
            let list: Vec<git2::IndexConflict> = idx.conflicts()?.collect::<std::result::Result<_, _>>()?;
            for c in list {
                let path_bytes = c.our.as_ref().or(c.their.as_ref()).or(c.ancestor.as_ref()).map(|e| e.path.clone()).unwrap_or_default();
                let path = String::from_utf8_lossy(&path_bytes).into_owned();
                idx.remove_path(Path::new(&path))?;
                match (c.our, c.their) {
                    (Some(ours), Some(theirs)) => {
                        // Remote keeps the original path; local goes to a conflict copy.
                        let copy_abs = conflict_copy_path(&self.root.join(&path));
                        let copy = crate::paths::to_rel(&self.root, &copy_abs).unwrap_or_default();
                        add_blob(&self.repo, &mut idx, &theirs, &path)?;
                        add_blob(&self.repo, &mut idx, &ours, &copy)?;
                        conflicts.push(ConflictCopy { path, copy });
                    }
                    // Deleted remotely, edited here: keep the edit.
                    (Some(ours), None) => add_blob(&self.repo, &mut idx, &ours, &path)?,
                    // Deleted here, edited remotely: keep the remote edit.
                    (None, Some(theirs)) => add_blob(&self.repo, &mut idx, &theirs, &path)?,
                    (None, None) => {}
                }
            }
        }
        let tree_id = idx.write_tree_to(&self.repo)?;
        let tree = self.repo.find_tree(tree_id)?;
        if self.repo.checkout_tree(tree.as_object(), Some(CheckoutBuilder::new().safe())).is_err() {
            return Ok(Integrated::Deferred);
        }
        let sig = self.signature(author)?;
        let msg = if conflicts.is_empty() {
            "sync: merge changes from GitHub".to_string()
        } else {
            format!("sync: merge changes from GitHub ({} conflict cop{} kept)", conflicts.len(), if conflicts.len() == 1 { "y" } else { "ies" })
        };
        let oid = self.repo.commit(None, &sig, &sig, &msg, &tree, &[&local, &remote])?;
        self.repo.reference(&branch_ref, oid, true, "sync: merge")?;
        let changed = diff_paths(&self.repo, Some(&local_tree), Some(&tree))?;
        Ok(Integrated::Updated { changed, conflicts })
    }

    /// Commits on the local branch the remote doesn't have.
    pub fn ahead(&self) -> usize {
        let Some(local) = self.head_commit() else { return 0 };
        match self.remote_commit() {
            Some(r) => self.repo.graph_ahead_behind(local.id(), r.id()).map(|(a, _)| a).unwrap_or(0),
            None => {
                let mut walk = match self.repo.revwalk() {
                    Ok(w) => w,
                    Err(_) => return 0,
                };
                let _ = walk.push(local.id());
                walk.count()
            }
        }
    }

    /// Files that differ between the remote branch and the working copy: what the
    /// "N changes waiting to upload" counter shows.
    pub fn pending_files(&self) -> Result<Vec<String>> {
        let mut set: std::collections::BTreeSet<String> = self.changes()?.into_iter().map(|(p, _)| p).collect();
        if let Some(head) = self.head_commit() {
            let head_tree = head.tree()?;
            let remote_tree = self.remote_commit().map(|c| c.tree()).transpose()?;
            if remote_tree.as_ref().map(|t| t.id()) != Some(head_tree.id()) {
                set.extend(diff_paths(&self.repo, remote_tree.as_ref(), Some(&head_tree))?);
            }
        }
        Ok(set.into_iter().collect())
    }

    pub fn push(&self, token: Option<&Secret>) -> Result<Pushed> {
        if self.head_commit().is_none() || self.ahead() == 0 {
            return Ok(Pushed::NothingToPush);
        }
        let mut remote = self.repo.find_remote(REMOTE)?;
        let tries = Cell::new(0);
        let rejected: RefCell<Option<String>> = RefCell::new(None);
        let mut cb = callbacks(token, &tries);
        cb.push_update_reference(|_r, status| {
            if let Some(s) = status {
                *rejected.borrow_mut() = Some(s.to_string());
            }
            Ok(())
        });
        let mut proxy = ProxyOptions::new();
        proxy.auto();
        let mut po = PushOptions::new();
        po.remote_callbacks(cb).proxy_options(proxy);
        let branch = self.branch();
        let spec = format!("refs/heads/{branch}:refs/heads/{branch}");
        match remote.push(&[spec.as_str()], Some(&mut po)) {
            Ok(()) => {}
            Err(e) if is_rejection(&e.message().to_lowercase()) => return Ok(Pushed::Rejected),
            Err(e) => return Err(e.into()),
        }
        drop(po);
        if let Some(msg) = rejected.into_inner() {
            if is_rejection(&msg.to_lowercase()) {
                return Ok(Pushed::Rejected);
            }
            return Err(HubError::Sync(format!("GitHub refused the upload: {msg}")));
        }
        // Keep the remote-tracking ref in step (libgit2 normally does this already).
        if let Some(h) = self.head_commit() {
            self.repo.reference(&self.remote_ref(), h.id(), true, "sync: pushed")?;
        }
        Ok(Pushed::Ok)
    }

    /// Recent commits for an in-app history view.
    pub fn log(&self, limit: usize) -> Result<Vec<(String, String, i64)>> {
        let mut out = Vec::new();
        let Some(h) = self.head_commit() else { return Ok(out) };
        let mut walk = self.repo.revwalk()?;
        walk.push(h.id())?;
        for oid in walk.take(limit) {
            let c = self.repo.find_commit(oid?)?;
            out.push((c.id().to_string(), c.summary().ok().flatten().unwrap_or("").to_string(), c.time().seconds()));
        }
        Ok(out)
    }
}

fn is_rejection(msg: &str) -> bool {
    msg.contains("non-fast") || msg.contains("fetch first") || msg.contains("rejected") || msg.contains("not present locally")
}

fn add_blob(repo: &Repository, idx: &mut git2::Index, src: &IndexEntry, path: &str) -> Result<()> {
    let _ = repo;
    let e = IndexEntry {
        ctime: src.ctime,
        mtime: src.mtime,
        dev: src.dev,
        ino: src.ino,
        mode: src.mode,
        uid: src.uid,
        gid: src.gid,
        file_size: src.file_size,
        id: src.id,
        flags: (path.len().min(0xFFF)) as u16,
        flags_extended: 0,
        path: path.as_bytes().to_vec(),
    };
    // The blob is already in the object database (it came from a commit), so the
    // in-memory merge index only needs an entry pointing at it.
    idx.add(&e)?;
    Ok(())
}

fn diff_paths(repo: &Repository, a: Option<&Tree>, b: Option<&Tree>) -> Result<Vec<String>> {
    let mut opts = DiffOptions::new();
    let diff = repo.diff_tree_to_tree(a, b, Some(&mut opts))?;
    let mut out = Vec::new();
    for d in diff.deltas() {
        for f in [d.old_file(), d.new_file()] {
            if let Some(p) = f.path().and_then(|p| p.to_str()) {
                let p = p.replace('\\', "/");
                if !out.contains(&p) {
                    out.push(p);
                }
            }
        }
    }
    Ok(out)
}

/// Spec 8.2 commit messages: `<module>: <action> <title>`, e.g. `study: edit Account Determination`.
pub fn commit_message(changes: &[(String, Delta)]) -> String {
    let interesting: Vec<&(String, Delta)> = changes
        .iter()
        .filter(|(p, _)| !p.ends_with(".gitkeep"))
        .collect();
    let list = if interesting.is_empty() { changes.iter().collect::<Vec<_>>() } else { interesting };
    // Prefer a Markdown record over its attachments for the headline.
    let main = list.iter().find(|(p, _)| p.ends_with(".md")).or(list.first()).copied();
    let Some((path, delta)) = main else { return "sync: update".into() };
    let module = module_of(path);
    let action = if is_conflict_copy(path) {
        "keep conflict copy of"
    } else {
        match delta {
            Delta::Added | Delta::Untracked => "add",
            Delta::Deleted => "delete",
            Delta::Renamed => "rename",
            _ => "edit",
        }
    };
    let title = title_of(path);
    let mut msg = format!("{module}: {action} {title}");
    if list.len() > 1 {
        msg.push_str(&format!(" (+{} more)", list.len() - 1));
    }
    msg
}

fn module_of(path: &str) -> &'static str {
    match path.split('/').next().unwrap_or("") {
        "00-dashboard" => "dashboard",
        "01-goals" => "goal",
        "02-exams" if path.contains("/syllabus/") => "syllabus",
        "02-exams" => "exam",
        "03-study" => "study",
        "04-sap-notes" => "sap-note",
        "05-links" => "link",
        "06-journal" => "journal",
        "07-interview" => "interview",
        "08-books" => "book",
        "09-tasks" => "task",
        "_settings" => "settings",
        "_templates" => "templates",
        "_trash" => "trash",
        _ => "hub",
    }
}

fn title_of(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    let stem = name.rsplit_once('.').map(|(s, _)| s).unwrap_or(name);
    if stem == "_topic" {
        // Topic files are named by folder.
        return path.split('/').nth(1).unwrap_or(stem).to_string();
    }
    stem.to_string()
}

/// Is `bytes` likely binary (NUL in the first 8 KB)? Used for reporting only.
pub fn looks_binary(bytes: &[u8]) -> bool {
    bytes.iter().take(8000).any(|b| *b == 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages() {
        let m = commit_message(&[("03-study/procurement/account-determination/Account Determination.md".into(), Delta::Modified)]);
        assert_eq!(m, "study: edit Account Determination");
        let m = commit_message(&[("04-sap-notes/1234567.md".into(), Delta::Added)]);
        assert_eq!(m, "sap-note: add 1234567");
        let m = commit_message(&[
            ("03-study/p/a/attachments/a-1.png".into(), Delta::Added),
            ("03-study/p/a/A.md".into(), Delta::Modified),
            ("03-study/p/a/attachments/a-2.png".into(), Delta::Added),
        ]);
        assert_eq!(m, "study: edit A (+2 more)");
        assert_eq!(commit_message(&[("03-study/procurement/_topic.md".into(), Delta::Added)]), "study: add procurement");
        assert_eq!(commit_message(&[("02-exams/c-ts452/syllabus/05-configuration.md".into(), Delta::Modified)]), "syllabus: edit 05-configuration");
    }
}
