//! Tauri commands: the whole API the front end calls. Thin wrappers over hub-core.
//! Every content command goes through `state.session()`, which fails while locked.
use crate::state::AppState;
use base64::Engine;
use hub_core::github::{self, RepoCheck};
use hub_core::search::{Filters, SearchIndex, SearchResult};
use hub_core::secrets::{LockState, Secret};
use hub_core::settings::{self, DeviceConfig};
use hub_core::study::{self, ChapterSummary, Created, TopicSummary};
use hub_core::sync::conflicts::{self, Conflict, Resolution};
use hub_core::sync::{HistoryEntry, SyncConfig, SyncStatus};
use hub_core::vault::{Document, Entry, SaveResult, TrashItem};
use hub_core::{records, HubError, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

fn now_unix() -> i64 {
    chrono::Utc::now().timestamp()
}

fn touched(state: &AppState, paths: &[String]) {
    if let Ok(s) = state.session() {
        s.runner.notify_change();
        s.index.write().unwrap().update_paths(&s.vault, paths);
    }
}

// ---------------------------------------------------------------- app + lock

#[derive(Serialize)]
pub struct AppStatus {
    setup_complete: bool,
    unlocked: bool,
    lock: LockState,
    data_dir: Option<PathBuf>,
    repo: Option<String>,
    default_data_dir: PathBuf,
}

#[tauri::command]
pub fn app_status(state: State<AppState>) -> AppStatus {
    let d = state.device.lock().unwrap().clone();
    AppStatus {
        setup_complete: d.setup_complete,
        unlocked: state.is_unlocked(),
        lock: state.secrets.state(now_unix()),
        data_dir: d.data_dir,
        repo: d.repo,
        default_data_dir: settings::default_data_dir(),
    }
}

#[derive(Serialize)]
pub struct LockScreen {
    display_name: String,
    clock_24h: bool,
    auto_lock_minutes: u64,
    wallpaper_interval_s: u64,
    wallpaper_count: usize,
}

/// What the lock screen needs before the PIN: greeting, clock format, carousel settings.
#[tauri::command]
pub fn lock_screen(state: State<AppState>) -> LockScreen {
    let v = state.settings_vault();
    let lock = v
        .as_ref()
        .and_then(|v| settings::get(v, "lock").ok())
        .unwrap_or_default();
    let app = v
        .as_ref()
        .and_then(|v| settings::get(v, "appearance").ok())
        .unwrap_or_default();
    LockScreen {
        display_name: v
            .as_ref()
            .map(settings::display_name)
            .unwrap_or_else(|| settings::DEFAULT_NAME.into()),
        clock_24h: app["clock_24h"].as_bool().unwrap_or(true),
        auto_lock_minutes: lock["auto_lock_minutes"].as_u64().unwrap_or(15),
        wallpaper_interval_s: lock["wallpaper_interval_s"].as_u64().unwrap_or(8),
        wallpaper_count: v
            .as_ref()
            .and_then(|v| settings::wallpapers(v).ok())
            .map(|w| w.len())
            .unwrap_or(0),
    }
}

fn data_url(bytes: &[u8], path: &str) -> String {
    let ext = path.rsplit('.').next().unwrap_or("").to_lowercase();
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        _ => "image/png",
    };
    format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

/// Wallpaper `index` (0-4) as a data URL, or null for the built-in gradient.
#[tauri::command]
pub fn lock_screen_wallpaper(state: State<AppState>, index: usize) -> Option<String> {
    let v = state.settings_vault()?;
    let rel = settings::wallpapers(&v).ok()?.into_iter().nth(index)?;
    let bytes = std::fs::read(v.abs(&rel).ok()?).ok()?;
    Some(data_url(&bytes, &rel))
}

#[tauri::command]
pub fn unlock(app: AppHandle, state: State<AppState>, pin: String) -> Result<AppStatus> {
    let token = state.secrets.unlock(&pin, now_unix())?;
    state.start_session(&app, token)?;
    state.unlocked.store(true, Ordering::SeqCst);
    Ok(app_status(state))
}

/// Lock (Ctrl+L, idle, Windows session lock). Sync keeps running underneath.
#[tauri::command]
pub fn lock(state: State<AppState>) {
    state.unlocked.store(false, Ordering::SeqCst);
}

#[derive(Deserialize)]
pub struct FirstRun {
    display_name: String,
    pin: String,
    /// Fine-grained PAT with contents read/write on the data repo. Empty = local only for now.
    token: String,
    /// `owner/name`, default `<login>/sap-learning-hub`.
    repo: String,
    data_dir: PathBuf,
    /// Skip the GitHub check (offline first run). Sync starts once online.
    #[serde(default)]
    offline: bool,
}

#[tauri::command]
pub fn setup_first_run(
    app: AppHandle,
    state: State<AppState>,
    args: FirstRun,
) -> Result<AppStatus> {
    if state.device.lock().unwrap().setup_complete && state.secrets.state(now_unix()).pin_set {
        return Err(HubError::Invalid(
            "Setup is already done; use Settings to change things".into(),
        ));
    }
    let token = args.token.trim().to_string();
    let repo = args.repo.trim().to_string();
    if !token.is_empty() && !args.offline {
        let check = github::check_repo(&token, &repo)?;
        if !check.can_push {
            return Err(HubError::Invalid("The token can read the repo but not write to it. Give it Contents: Read and write.".into()));
        }
    }
    let remote = (!repo.is_empty()).then(|| format!("https://github.com/{repo}.git"));
    let secret = (!token.is_empty()).then(|| Secret::new(token.clone()));
    hub_core::setup::prepare_data_folder(&args.data_dir, remote.as_deref(), secret.as_ref())?;
    state
        .secrets
        .set_pin_and_token(&args.pin, (!token.is_empty()).then_some(token.as_str()))?;
    let vault = hub_core::vault::Vault::new(&args.data_dir);
    let mut m = Map::new();
    m.insert(
        "display_name".into(),
        Value::String(if args.display_name.trim().is_empty() {
            settings::DEFAULT_NAME.into()
        } else {
            args.display_name.trim().into()
        }),
    );
    settings::update(&vault, "profile", &m)?;
    {
        let mut d = state.device.lock().unwrap();
        *d = DeviceConfig {
            data_dir: Some(args.data_dir.clone()),
            repo: (!repo.is_empty()).then_some(repo),
            remote_url: None,
            setup_complete: true,
            large_dir: d.large_dir.clone(),
        };
        d.save(&state.app_dir)?;
    }
    state.start_session(&app, secret)?;
    state.unlocked.store(true, Ordering::SeqCst);
    Ok(app_status(state))
}

#[tauri::command]
pub fn check_github(token: String, repo: String) -> Result<RepoCheck> {
    github::check_repo(&token, &repo)
}

#[tauri::command]
pub fn change_pin(state: State<AppState>, old_pin: String, new_pin: String) -> Result<()> {
    state.secrets.change_pin(&old_pin, &new_pin, now_unix())
}

/// Forgot PIN: re-entering a working GitHub token proves ownership (spec 6.1).
#[tauri::command]
pub fn reset_pin(
    app: AppHandle,
    state: State<AppState>,
    token: String,
    new_pin: String,
) -> Result<AppStatus> {
    let repo = state
        .device
        .lock()
        .unwrap()
        .repo
        .clone()
        .ok_or_else(|| HubError::Invalid("No GitHub repo is set up on this device".into()))?;
    github::check_repo(token.trim(), &repo)?;
    state
        .secrets
        .set_pin_and_token(&new_pin, Some(token.trim()))?;
    state.start_session(&app, Some(Secret::new(token.trim())))?;
    state.unlocked.store(true, Ordering::SeqCst);
    Ok(app_status(state))
}

#[tauri::command]
pub fn replace_token(state: State<AppState>, pin: String, token: String) -> Result<()> {
    state
        .secrets
        .replace_token(&pin, token.trim(), now_unix())?;
    if let Ok(s) = state.session() {
        s.engine.set_token(Some(Secret::new(token.trim())));
        s.runner.poke();
    }
    Ok(())
}

// ---------------------------------------------------------------- files

#[tauri::command]
pub fn read_file(state: State<AppState>, path: String) -> Result<Document> {
    state.session()?.vault.read(&path)
}

/// Autosave of a Markdown record's body; frontmatter stays byte-identical except `updated`.
#[tauri::command]
pub fn save_body(
    state: State<AppState>,
    path: String,
    body: String,
    hash: Option<String>,
) -> Result<SaveResult> {
    let r = state
        .session()?
        .vault
        .save_body(&path, &body, hash.as_deref())?;
    touched(&state, &[r.path.clone()]);
    Ok(r)
}

#[tauri::command]
pub fn write_file(
    state: State<AppState>,
    path: String,
    raw: String,
    hash: Option<String>,
) -> Result<SaveResult> {
    let r = state
        .session()?
        .vault
        .write_text(&path, &raw, hash.as_deref())?;
    touched(&state, &[r.path.clone()]);
    Ok(r)
}

/// Form fields -> frontmatter, preserving every other field and comment.
#[tauri::command]
pub fn set_fields(
    state: State<AppState>,
    path: String,
    fields: Map<String, Value>,
) -> Result<SaveResult> {
    let r = state.session()?.vault.set_fields(&path, &fields)?;
    touched(&state, &[r.path.clone()]);
    Ok(r)
}

#[tauri::command]
pub fn list_dir(state: State<AppState>, path: String) -> Result<Vec<Entry>> {
    state.session()?.vault.list_dir(&path)
}

/// Delete = move to `_trash/` (30-day retention).
#[tauri::command]
pub fn delete_path(state: State<AppState>, path: String) -> Result<String> {
    let s = state.session()?;
    let files: Vec<String> = s
        .vault
        .content_files(false, true)
        .into_iter()
        .filter(|f| f == &path || f.starts_with(&format!("{path}/")))
        .collect();
    let t = s.vault.trash(&path)?;
    touched(&state, &files);
    Ok(t)
}

#[tauri::command]
pub fn list_trash(state: State<AppState>) -> Result<Vec<TrashItem>> {
    state.session()?.vault.list_trash()
}

#[tauri::command]
pub fn restore_trash(state: State<AppState>, trash_path: String) -> Result<String> {
    let s = state.session()?;
    let p = s.vault.restore(&trash_path)?;
    let files: Vec<String> = s
        .vault
        .content_files(false, true)
        .into_iter()
        .filter(|f| f == &p || f.starts_with(&format!("{p}/")))
        .collect();
    touched(&state, &files);
    Ok(p)
}

/// Open a file in its default program (Word for chapters, the viewer for PDFs).
/// Hub path -> file on disk. A `.cloud.md` card resolves to the big file in Google Drive.
fn real_path(state: &AppState, path: &str) -> Result<PathBuf> {
    let s = state.session()?;
    if hub_core::large::is_card(path) {
        let folder = state.device.lock().unwrap().large_folder();
        return hub_core::large::resolve_card(&s.vault, folder.as_deref(), path);
    }
    s.vault.abs(path)
}

// ---------------------------------------------------------------- large files

#[tauri::command]
pub fn storage_get(state: State<AppState>) -> Result<hub_core::large::LargeFolder> {
    let d = state.device.lock().unwrap().clone();
    Ok(hub_core::large::resolve_folder(d.large_dir.as_deref()))
}

/// Choose the large files folder; `None` goes back to finding Google Drive automatically.
#[tauri::command]
pub fn storage_set(state: State<AppState>, path: Option<PathBuf>) -> Result<hub_core::large::LargeFolder> {
    if let Some(p) = &path {
        if !p.is_dir() {
            return Err(HubError::NotFound(format!("{} isn't a folder", p.display())));
        }
    }
    let mut d = state.device.lock().unwrap();
    d.large_dir = path;
    d.save(&state.app_dir)?;
    Ok(hub_core::large::resolve_folder(d.large_dir.as_deref()))
}

#[tauri::command]
pub fn open_external(app: AppHandle, state: State<AppState>, path: String) -> Result<()> {
    let abs = real_path(&state, &path)?;
    app.opener()
        .open_path(abs.to_string_lossy(), None::<&str>)
        .map_err(|e| HubError::Invalid(format!("Could not open the file: {e}")))
}

#[tauri::command]
pub fn reveal_in_explorer(app: AppHandle, state: State<AppState>, path: String) -> Result<()> {
    let abs = real_path(&state, &path)?;
    app.opener()
        .reveal_item_in_dir(abs)
        .map_err(|e| HubError::Invalid(format!("Could not open the folder: {e}")))
}

#[tauri::command]
pub fn open_url(app: AppHandle, url: String) -> Result<()> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err(HubError::Invalid("Only web links can be opened".into()));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| HubError::Invalid(format!("Could not open the link: {e}")))
}

// ---------------------------------------------------------------- study

#[tauri::command]
pub fn study_list_topics(state: State<AppState>) -> Result<Vec<TopicSummary>> {
    study::list_topics(&state.session()?.vault)
}

#[tauri::command]
pub fn study_list_chapters(
    state: State<AppState>,
    topic_dir: String,
) -> Result<Vec<ChapterSummary>> {
    study::list_chapters(&state.session()?.vault, &topic_dir)
}

#[tauri::command]
pub fn study_create_topic(state: State<AppState>, name: String) -> Result<TopicSummary> {
    study::create_topic(&state.session()?.vault, &name)
}

/// Topic + chapter title -> `<Chapter>.docx`, then opened straight in Word (unless `open` is false).
#[tauri::command]
pub fn study_create_chapter(
    app: AppHandle,
    state: State<AppState>,
    topic: String,
    title: String,
    open: Option<bool>,
) -> Result<Created> {
    let s = state.session()?;
    let c = study::create_chapter(&s.vault, &topic, &title)?;
    touched(&state, &[c.path.clone()]);
    if open.unwrap_or(true) {
        let abs = s.vault.abs(&c.path)?;
        app.opener()
            .open_path(abs.to_string_lossy(), None::<&str>)
            .map_err(|e| {
                HubError::Invalid(format!(
                    "Chapter created, but Word could not be opened: {e}"
                ))
            })?;
    }
    Ok(c)
}

/// New chapter from an existing Word file on this PC: copied in as `<Chapter>.docx`.
#[tauri::command]
pub fn study_import_chapter(
    app: AppHandle,
    state: State<AppState>,
    topic: String,
    title: String,
    source_path: PathBuf,
    open: Option<bool>,
) -> Result<Created> {
    let s = state.session()?;
    let folder = state.device.lock().unwrap().large_folder();
    let c = study::import_chapter(&s.vault, &topic, &title, &source_path, folder.as_deref())?;
    touched(&state, &[c.path.clone()]);
    if open.unwrap_or(true) {
        let abs = real_path(&state, &c.path)?;
        app.opener()
            .open_path(abs.to_string_lossy(), None::<&str>)
            .map_err(|e| {
                HubError::Invalid(format!(
                    "Chapter imported, but Word could not be opened: {e}"
                ))
            })?;
    }
    Ok(c)
}

#[tauri::command]
pub fn study_rename_chapter(
    state: State<AppState>,
    chapter_dir: String,
    new_title: String,
) -> Result<ChapterSummary> {
    let s = state.session()?;
    let old: Vec<String> = s
        .vault
        .content_files(false, true)
        .into_iter()
        .filter(|f| f.starts_with(&format!("{chapter_dir}/")))
        .collect();
    let r = study::rename_chapter(&s.vault, &chapter_dir, &new_title)?;
    let mut all = old;
    all.push(r.path.clone());
    touched(&state, &all);
    Ok(r)
}

#[tauri::command]
pub fn study_rename_topic(
    state: State<AppState>,
    topic_dir: String,
    new_name: String,
) -> Result<TopicSummary> {
    let s = state.session()?;
    let r = study::rename_topic(&s.vault, &topic_dir, &new_name)?;
    // Many paths moved: rebuild the index in the background.
    let (vault, index) = (s.vault.clone(), s.index.clone());
    std::thread::spawn(move || *index.write().unwrap() = SearchIndex::build(&vault));
    s.runner.notify_change();
    Ok(r)
}

// ---------------------------------------------------------------- other modules

/// Create a record for any module. `kind` and `args`:
/// sap_note {note_no, title} · link {url, title, allow_duplicate} · journal_today {} ·
/// task {title, section} · question {question, topic} · goal {title} ·
/// exam {code, name, passing_score} · book {title, category} · book_category {category}
#[tauri::command]
pub fn create_record(
    state: State<AppState>,
    kind: String,
    args: Map<String, Value>,
) -> Result<Created> {
    let s = state.session()?;
    let v = &s.vault;
    let a = |k: &str| {
        args.get(k)
            .and_then(|x| {
                x.as_str()
                    .map(String::from)
                    .or_else(|| x.as_u64().map(|n| n.to_string()))
            })
            .unwrap_or_default()
    };
    let c = match kind.as_str() {
        "sap_note" => records::create_sap_note(v, &a("note_no"), &a("title"))?,
        "link" => records::create_link(
            v,
            &a("url"),
            &a("title"),
            args.get("allow_duplicate")
                .and_then(|x| x.as_bool())
                .unwrap_or(false),
        )?,
        "journal_today" => records::journal_today(v)?,
        "journal_day" => records::journal_day(v, &a("date"))?,
        "task" => records::create_task(v, &a("title"), &a("section"))?,
        "question" => records::create_question(v, &a("question"), &a("topic"))?,
        "goal" => records::create_goal(v, &a("title"))?,
        "exam" => records::create_exam(
            v,
            &a("code"),
            &a("name"),
            a("passing_score").parse().unwrap_or(76),
        )?,
        "syllabus_area" => records::create_syllabus_area(
            v,
            &a("exam_dir"),
            &a("exam"),
            &a("area"),
            &a("weight_pct"),
            a("order").parse().unwrap_or(1),
        )?,
        "book" => records::create_book(v, &a("title"), &a("category"))?,
        "book_category" => {
            let dir = records::create_book_category(v, &a("category"))?;
            Created {
                path: dir.clone(),
                dir,
                body_offset: 0,
            }
        }
        other => return Err(HubError::Invalid(format!("Unknown record kind {other}"))),
    };
    touched(&state, &[c.path.clone()]);
    Ok(c)
}

#[tauri::command]
pub fn find_sap_note(
    state: State<AppState>,
    note_no: String,
) -> Result<Option<records::Duplicate>> {
    Ok(records::find_sap_note(
        &state.session()?.vault,
        note_no.trim().trim_start_matches('0'),
    ))
}

#[tauri::command]
pub fn find_link(state: State<AppState>, url: String) -> Result<Vec<records::Duplicate>> {
    Ok(records::find_link(&state.session()?.vault, &url))
}

// ---------------------------------------------------------------- settings

#[tauri::command]
pub fn settings_get(state: State<AppState>, section: String) -> Result<Value> {
    settings::get(&state.session()?.vault, &section)
}

#[tauri::command]
pub fn settings_update(
    state: State<AppState>,
    section: String,
    patch: Map<String, Value>,
) -> Result<Value> {
    let s = state.session()?;
    let fm = settings::update(&s.vault, &section, &patch)?;
    match section.as_str() {
        "sync" => s.runner.set_config(SyncConfig::from_settings(&fm)),
        "profile" => s.engine.set_author(&settings::display_name(&s.vault)),
        "appearance" => s
            .engine
            .set_clock_24h(fm["clock_24h"].as_bool().unwrap_or(true)),
        _ => {}
    }
    s.runner.notify_change();
    Ok(fm)
}

/// The profile photo as a data URL (also used on the lock screen, so no session needed).
#[tauri::command]
pub fn profile_photo(state: State<AppState>) -> Option<String> {
    let v = state.settings_vault()?;
    let rel = settings::profile_photo(&v)?;
    let bytes = std::fs::read(v.abs(&rel).ok()?).ok()?;
    Some(data_url(&bytes, &rel))
}

#[tauri::command]
pub fn profile_photo_set(state: State<AppState>, source_path: PathBuf) -> Result<Option<String>> {
    let s = state.session()?;
    settings::set_profile_photo(&s.vault, &source_path)?;
    s.runner.notify_change();
    Ok(profile_photo(state))
}

#[tauri::command]
pub fn profile_photo_remove(state: State<AppState>) -> Result<()> {
    let s = state.session()?;
    settings::remove_profile_photo(&s.vault)?;
    s.runner.notify_change();
    Ok(())
}

#[tauri::command]
pub fn wallpaper_add(state: State<AppState>, source_path: PathBuf) -> Result<Vec<String>> {
    let s = state.session()?;
    let r = settings::add_wallpaper(&s.vault, &source_path)?;
    s.runner.notify_change();
    Ok(r)
}

#[tauri::command]
pub fn wallpaper_remove(state: State<AppState>, path: String) -> Result<Vec<String>> {
    let s = state.session()?;
    let r = settings::remove_wallpaper(&s.vault, &path)?;
    s.runner.notify_change();
    Ok(r)
}

#[tauri::command]
pub fn wallpaper_reorder(state: State<AppState>, paths: Vec<String>) -> Result<Vec<String>> {
    let s = state.session()?;
    let r = settings::reorder_wallpapers(&s.vault, &paths)?;
    s.runner.notify_change();
    Ok(r)
}

// ---------------------------------------------------------------- sync

#[derive(Serialize)]
pub struct SyncPanel {
    status: SyncStatus,
    history: Vec<HistoryEntry>,
    running: bool,
}

/// Works while locked too (the top-bar chip and Settings > Sync).
#[tauri::command]
pub fn sync_status(state: State<AppState>) -> Result<SyncPanel> {
    let s = state
        .session
        .read()
        .unwrap()
        .clone()
        .ok_or_else(|| HubError::Invalid("Finish setup first".into()))?;
    Ok(SyncPanel {
        status: s.engine.status(),
        history: s.engine.history(),
        running: s.engine.is_running(),
    })
}

/// "Sync now" (and Ctrl+S). Returns at once; progress arrives as `hub://sync` events.
#[tauri::command]
pub fn sync_now(state: State<AppState>) -> Result<()> {
    let s = state.session()?;
    if s.engine.is_running() {
        return Err(HubError::Sync("A sync is already running".into()));
    }
    s.runner.request_sync();
    Ok(())
}

#[tauri::command]
pub fn conflicts_list(state: State<AppState>) -> Result<Vec<Conflict>> {
    let s = state.session()?;
    Ok(conflicts::list(&s.engine.conflict_copies()))
}

#[tauri::command]
pub fn conflict_resolve(
    state: State<AppState>,
    copy: String,
    resolution: Resolution,
) -> Result<String> {
    let s = state.session()?;
    let p = conflicts::resolve(&s.vault, &copy, resolution)?;
    touched(&state, &[p.clone(), copy]);
    s.runner.request_sync();
    Ok(p)
}

// ---------------------------------------------------------------- search

#[tauri::command]
pub fn search(
    state: State<AppState>,
    query: String,
    filters: Option<Filters>,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<SearchResult> {
    let s = state.session()?;
    let idx = s.index.read().unwrap();
    Ok(idx.query(
        &query,
        &filters.unwrap_or_default(),
        offset.unwrap_or(0),
        limit.unwrap_or(50).min(500),
    ))
}

/// Settings > Search > Rebuild (runs on all cores).
#[tauri::command]
pub fn search_rebuild(state: State<AppState>) -> Result<usize> {
    let s = state.session()?;
    let built = SearchIndex::build(&s.vault);
    let n = built.len();
    *s.index.write().unwrap() = built;
    Ok(n)
}
