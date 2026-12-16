//! Process-wide state. Content is only reachable through `AppState::session()`,
//! which refuses while the app is locked (spec 6.1: no content before a correct PIN).
use hub_core::search::SearchIndex;
use hub_core::secrets::{Secret, SecretStore};
use hub_core::settings::DeviceConfig;
use hub_core::sync::{SyncConfig, SyncEngine, SyncEvent, SyncRunner};
use hub_core::vault::Vault;
use hub_core::watcher::{self, FsBatch, FsWatcher};
use hub_core::{HubError, Result};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use tauri::{AppHandle, Emitter};

pub const EV_SYNC: &str = "hub://sync";
pub const EV_FS: &str = "hub://fs";
pub const EV_SEARCH_READY: &str = "hub://search-ready";

pub struct Session {
    pub vault: Arc<Vault>,
    pub engine: Arc<SyncEngine>,
    pub runner: SyncRunner,
    pub index: Arc<RwLock<SearchIndex>>,
    _watcher: Option<FsWatcher>,
}

pub struct AppState {
    pub app_dir: PathBuf,
    pub device: Mutex<DeviceConfig>,
    pub secrets: SecretStore,
    pub unlocked: AtomicBool,
    pub session: RwLock<Option<Arc<Session>>>,
}

impl AppState {
    pub fn new(app_dir: PathBuf) -> AppState {
        let _ = std::fs::create_dir_all(&app_dir);
        AppState {
            device: Mutex::new(DeviceConfig::load(&app_dir)),
            secrets: SecretStore::new(&app_dir),
            unlocked: AtomicBool::new(false),
            session: RwLock::new(None),
            app_dir,
        }
    }

    pub fn is_unlocked(&self) -> bool {
        self.unlocked.load(Ordering::SeqCst)
    }

    /// The running session, only when unlocked.
    pub fn session(&self) -> Result<Arc<Session>> {
        if !self.is_unlocked() {
            return Err(HubError::Locked);
        }
        self.session.read().unwrap().clone().ok_or_else(|| HubError::Invalid("Finish setup first".into()))
    }

    /// Settings-only access to the data folder (lock screen needs name + wallpapers).
    pub fn settings_vault(&self) -> Option<Vault> {
        self.device.lock().unwrap().data_dir.clone().map(Vault::new)
    }

    /// Start sync, watcher and search once (first unlock). Later unlocks just refresh the token.
    pub fn start_session(&self, app: &AppHandle, token: Option<Secret>) -> Result<Arc<Session>> {
        if let Some(s) = self.session.read().unwrap().clone() {
            s.engine.set_token(token);
            s.runner.poke();
            return Ok(s);
        }
        let data_dir = self.device.lock().unwrap().data_dir.clone().ok_or_else(|| HubError::Invalid("Finish setup first".into()))?;
        let vault = Arc::new(Vault::new(&data_dir));
        hub_core::seed::ensure_structure(&vault)?;
        let _ = vault.purge_trash(30);

        let engine = SyncEngine::new(&data_dir, &self.app_dir);
        engine.set_token(token);
        engine.set_author(&hub_core::settings::display_name(&vault));
        let appearance = hub_core::settings::get(&vault, "appearance").unwrap_or_default();
        engine.set_clock_24h(appearance["clock_24h"].as_bool().unwrap_or(true));

        let index = Arc::new(RwLock::new(SearchIndex::default()));
        {
            let (app, index, vault) = (app.clone(), index.clone(), vault.clone());
            engine.on_event(move |e| {
                if let SyncEvent::Pulled { paths } = e {
                    index.write().unwrap().update_paths(&vault, paths);
                }
                let _ = app.emit(EV_SYNC, e);
            });
        }
        let cfg = SyncConfig::from_settings(&hub_core::settings::get(&vault, "sync").unwrap_or_default());
        let runner = SyncRunner::start(engine.clone(), cfg);

        // Build the search index on all cores without blocking unlock.
        {
            let (app, index, vault) = (app.clone(), index.clone(), vault.clone());
            std::thread::spawn(move || {
                let built = SearchIndex::build(&vault);
                let n = built.len();
                *index.write().unwrap() = built;
                let _ = app.emit(EV_SEARCH_READY, n);
            });
        }

        let session = Arc::new_cyclic(|weak: &std::sync::Weak<Session>| {
            let watcher = {
                let (app, weak, vault2) = (app.clone(), weak.clone(), vault.clone());
                watcher::watch(vault.clone(), move |batch: FsBatch| {
                    if let Some(s) = weak.upgrade() {
                        s.runner.notify_change();
                        s.index.write().unwrap().update_paths(&vault2, &batch.changed);
                    }
                    let _ = app.emit(EV_FS, &batch);
                })
                .map_err(|e| log::warn!("watcher: {e}"))
                .ok()
            };
            Session { vault, engine, runner, index, _watcher: watcher }
        });
        *self.session.write().unwrap() = Some(session.clone());
        Ok(session)
    }
}
