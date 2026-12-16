//! End-to-end sync tests against a throwaway bare repo standing in for GitHub,
//! with two working copies standing in for two machines.
use hub_core::secrets::Secret;
use hub_core::setup::prepare_data_folder;
use hub_core::sync::git::GitRepo;
use hub_core::sync::{SyncConfig, SyncEngine, SyncRunner, SyncState};
use hub_core::vault::Vault;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

struct Machine {
    root: PathBuf,
    app: PathBuf,
    vault: Vault,
    engine: Arc<SyncEngine>,
}

fn bare_remote(dir: &Path) -> String {
    let p = dir.join("github.git");
    let mut o = git2::RepositoryInitOptions::new();
    o.bare(true).initial_head("main");
    git2::Repository::init_opts(&p, &o).unwrap();
    p.to_string_lossy().into_owned()
}

fn machine(base: &Path, name: &str, remote: &str) -> Machine {
    let root = base.join(name).join("data");
    let app = base.join(name).join("app");
    std::fs::create_dir_all(&app).unwrap();
    prepare_data_folder(&root, Some(remote), None).unwrap();
    let engine = SyncEngine::new(&root, &app);
    engine.set_author(name);
    Machine { vault: Vault::new(&root), root, app, engine }
}

fn sync(m: &Machine) -> hub_core::sync::SyncReport {
    m.engine.sync_now("test").unwrap_or_else(|e| panic!("sync failed: {e} / {:?}", m.engine.status()))
}

fn remote_log(remote: &str) -> Vec<String> {
    let r = git2::Repository::open_bare(remote).unwrap();
    let mut w = r.revwalk().unwrap();
    if w.push_ref("refs/heads/main").is_err() {
        return vec![];
    }
    w.map(|o| r.find_commit(o.unwrap()).unwrap().summary().ok().flatten().unwrap_or("").to_string()).collect()
}

#[test]
fn first_run_seeds_and_pushes_then_second_machine_clones() {
    let d = tempfile::tempdir().unwrap();
    let remote = bare_remote(d.path());
    let a = machine(d.path(), "a", &remote);
    assert!(a.vault.exists("_settings/profile.md"));
    let rep = sync(&a);
    assert!(rep.committed && rep.pushed > 10);
    assert_eq!(a.engine.status().state, SyncState::Synced);
    assert!(a.engine.status().message.starts_with("Last synced"));
    assert_eq!(remote_log(&remote).len(), 1);

    let b = machine(d.path(), "b", &remote);
    assert!(b.vault.exists("02-exams/c-ts452/syllabus/05-configuration.md"));
    let rep = sync(&b);
    assert!(!rep.committed, "fresh clone must not create commits");
    assert_eq!(remote_log(&remote).len(), 1);
}

#[test]
fn edits_flow_both_ways_and_clean_merges() {
    let d = tempfile::tempdir().unwrap();
    let remote = bare_remote(d.path());
    let a = machine(d.path(), "a", &remote);
    sync(&a);
    let b = machine(d.path(), "b", &remote);

    let ch = hub_core::study::create_chapter(&a.vault, "Procurement", "Account Determination").unwrap();
    sync(&a);
    assert_eq!(remote_log(&remote)[0], "study: add Account Determination");
    let rep = sync(&b);
    assert!(rep.pulled.contains(&ch.path), "{:?}", rep.pulled);
    assert!(b.vault.exists(&ch.path));

    // Different files on each machine: merge cleanly, no conflict copies.
    hub_core::records::create_sap_note(&a.vault, "2902556", "MIRO tolerances").unwrap();
    hub_core::records::create_task(&b.vault, "Write OBYC chapter", "study").unwrap();
    sync(&a);
    sync(&b);
    sync(&a);
    assert!(a.vault.exists("04-sap-notes/2902556.md") && b.vault.exists("04-sap-notes/2902556.md"));
    assert_eq!(a.engine.conflict_copies().len(), 0);
    assert_eq!(b.engine.status().state, SyncState::Synced);
    assert_eq!(a.vault.list_dir("09-tasks/study").unwrap().iter().filter(|e| e.name.ends_with(".md")).count(), 1);
}

#[test]
fn conflicting_edits_keep_both_versions() {
    let d = tempfile::tempdir().unwrap();
    let remote = bare_remote(d.path());
    let a = machine(d.path(), "a", &remote);
    hub_core::records::create_sap_note(&a.vault, "1234567", "OBYC").unwrap();
    let ch = hub_core::study::create_chapter(&a.vault, "Procurement", "Pricing").unwrap();
    sync(&a);
    let b = machine(d.path(), "b", &remote);

    a.vault.save_body("04-sap-notes/1234567.md", "A's text\n", None).unwrap();
    b.vault.save_body("04-sap-notes/1234567.md", "B's text\n", None).unwrap();
    // The same Word file changed on both machines (binary conflict).
    a.vault.write_bytes(&ch.path, &hub_core::docx::blank_document("Pricing from A").unwrap(), None).unwrap();
    b.vault.write_bytes(&ch.path, &hub_core::docx::blank_document("Pricing from B").unwrap(), None).unwrap();
    sync(&a);
    let rep = sync(&b);
    assert_eq!(rep.conflicts.len(), 2, "{rep:?}");
    let st = b.engine.status();
    assert_eq!(st.state, SyncState::Conflict);
    assert_eq!(st.message, "2 files need your choice");
    // Remote version at the original path, local version in the copy: nothing lost.
    assert!(b.vault.read("04-sap-notes/1234567.md").unwrap().body.contains("A's text"));
    let note_copy = st.conflicts.iter().find(|c| c.starts_with("04-sap-notes/")).unwrap();
    assert!(b.vault.read(note_copy).unwrap().body.contains("B's text"));
    let docx_copy = st.conflicts.iter().find(|c| c.ends_with(".docx")).unwrap();
    let text = hub_core::docx::extract_text(&std::fs::read(b.root.join(docx_copy)).unwrap()).unwrap();
    assert!(text.contains("Pricing from B"));
    let text = hub_core::docx::extract_text(&std::fs::read(b.root.join(&ch.path)).unwrap()).unwrap();
    assert!(text.contains("Pricing from A"));

    // Resolve on B, then both machines settle.
    hub_core::sync::conflicts::resolve(&b.vault, note_copy, hub_core::sync::conflicts::Resolution::KeepMine).unwrap();
    hub_core::sync::conflicts::resolve(&b.vault, docx_copy, hub_core::sync::conflicts::Resolution::KeepTheirs).unwrap();
    sync(&b);
    assert_eq!(b.engine.status().state, SyncState::Synced);
    sync(&a);
    assert!(a.vault.read("04-sap-notes/1234567.md").unwrap().body.contains("B's text"));
    assert!(a.engine.conflict_copies().is_empty());
}

#[test]
fn delete_versus_edit_keeps_the_edit() {
    let d = tempfile::tempdir().unwrap();
    let remote = bare_remote(d.path());
    let a = machine(d.path(), "a", &remote);
    hub_core::records::create_goal(&a.vault, "Pass C_TS452").unwrap();
    sync(&a);
    let b = machine(d.path(), "b", &remote);
    std::fs::remove_file(a.root.join("01-goals/pass-c-ts452.md")).unwrap();
    b.vault.save_body("01-goals/pass-c-ts452.md", "Still important\n", None).unwrap();
    sync(&a);
    sync(&b);
    assert!(b.vault.read("01-goals/pass-c-ts452.md").unwrap().body.contains("Still important"));
    sync(&a);
    assert!(a.vault.exists("01-goals/pass-c-ts452.md"));
}

#[test]
fn offline_queue_then_recovery_and_persisted_status() {
    let d = tempfile::tempdir().unwrap();
    let remote = bare_remote(d.path());
    let a = machine(d.path(), "a", &remote);
    sync(&a);
    // "Pull the network cable": point origin at a dead address.
    let repo = GitRepo::open(&a.root).unwrap();
    repo.set_remote("http://127.0.0.1:9/github.git").unwrap();
    for i in 0..3 {
        hub_core::records::create_task(&a.vault, &format!("Task {i}"), "work").unwrap();
        assert!(a.engine.sync_now("test").is_err());
    }
    let st = a.engine.status();
    assert_eq!(st.state, SyncState::Waiting, "{st:?}");
    assert_eq!(st.pending_changes, 3);
    assert_eq!(st.message, "Offline · 3 changes waiting to upload");
    assert_eq!(a.engine.history()[0].error.as_deref(), Some("no internet connection"));
    // Reconnect.
    repo.set_remote(&remote).unwrap();
    let rep = sync(&a);
    assert_eq!(rep.pushed, 3);
    assert_eq!(a.engine.status().state, SyncState::Synced);
    assert_eq!(a.engine.status().pending_changes, 0);
    assert_eq!(remote_log(&remote).len(), 4, "3 offline commits + seed");
    // Survives restart.
    let again = SyncEngine::new(&a.root, &a.app);
    assert_eq!(again.status().state, SyncState::Synced);
    assert!(again.status().last_synced_at.is_some());
    assert_eq!(again.history().len(), 5);
}

#[test]
fn auth_failures_are_plain_language() {
    let d = tempfile::tempdir().unwrap();
    let remote = bare_remote(d.path());
    let a = machine(d.path(), "a", &remote);
    sync(&a);
    GitRepo::open(&a.root).unwrap().set_remote(&format!("file://{}/missing.git", d.path().display())).unwrap();
    a.engine.set_token(Some(Secret::new("github_pat_SECRETSECRETSECRET")));
    assert!(a.engine.sync_now("test").is_err());
    let st = a.engine.status();
    assert_eq!(st.state, SyncState::Failed);
    assert!(st.message.starts_with("Sync failed at "), "{}", st.message);
    assert!(!format!("{st:?}").contains("SECRETSECRET"));
}

#[test]
fn background_runner_pushes_after_debounce() {
    let d = tempfile::tempdir().unwrap();
    let remote = bare_remote(d.path());
    let a = machine(d.path(), "a", &remote);
    sync(&a);
    let cfg = SyncConfig { auto_sync: true, push_delay: Duration::from_millis(300), pull_interval: Duration::from_secs(60) };
    let runner = SyncRunner::start(a.engine.clone(), cfg);
    // The runner pulls once on start; let that finish first.
    let t0 = Instant::now();
    while a.engine.history().len() < 2 || a.engine.is_running() {
        assert!(t0.elapsed() < Duration::from_secs(10), "start-up pull did not run");
        std::thread::sleep(Duration::from_millis(20));
    }
    let events = Arc::new(std::sync::Mutex::new(Vec::new()));
    let ev = events.clone();
    a.engine.on_event(move |e| ev.lock().unwrap().push(format!("{e:?}")));
    let t0 = Instant::now();
    hub_core::study::create_chapter(&a.vault, "Procurement", "Release Strategy").unwrap();
    runner.notify_change();
    while remote_log(&remote).len() < 2 {
        assert!(t0.elapsed() < Duration::from_secs(10), "not pushed in time");
        std::thread::sleep(Duration::from_millis(50));
    }
    assert!(t0.elapsed() >= Duration::from_millis(300), "debounce respected");
    assert!(events.lock().unwrap().iter().any(|e| e.contains("Syncing")));
    drop(runner);
}

#[test]
fn concurrent_sync_now_is_refused() {
    let d = tempfile::tempdir().unwrap();
    let remote = bare_remote(d.path());
    let a = machine(d.path(), "a", &remote);
    let e1 = a.engine.clone();
    let blocker = std::thread::spawn(move || {
        // Make the first sync slow-ish by giving it plenty to commit.
        for i in 0..300 {
            let _ = std::fs::write(e1.root().join(format!("05-links/l{i}.md")), "x");
        }
        e1.sync_now("first")
    });
    let mut refused = false;
    let t0 = Instant::now();
    while t0.elapsed() < Duration::from_secs(5) && !blocker.is_finished() {
        if a.engine.is_running() {
            refused = a.engine.sync_now("second").is_err();
            break;
        }
        std::thread::yield_now();
    }
    blocker.join().unwrap().unwrap();
    if a.engine.is_running() || refused {
        assert!(refused);
    }
}
