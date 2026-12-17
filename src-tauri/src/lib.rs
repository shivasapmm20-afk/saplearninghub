//! SAP Learning Hub desktop app: Tauri shell around `hub-core`.
mod commands;
mod state;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let dir = app.path().app_data_dir().expect("app data dir");
            app.manage(state::AppState::new(dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_status,
            commands::lock_screen,
            commands::lock_screen_wallpaper,
            commands::unlock,
            commands::lock,
            commands::setup_first_run,
            commands::check_github,
            commands::change_pin,
            commands::reset_pin,
            commands::replace_token,
            commands::read_file,
            commands::save_body,
            commands::write_file,
            commands::set_fields,
            commands::list_dir,
            commands::delete_path,
            commands::list_trash,
            commands::restore_trash,
            commands::open_external,
            commands::reveal_in_explorer,
            commands::open_url,
            commands::study_list_topics,
            commands::study_list_chapters,
            commands::study_create_topic,
            commands::study_create_chapter,
            commands::study_import_chapter,
            commands::storage_get,
            commands::profile_photo,
            commands::profile_photo_set,
            commands::profile_photo_remove,
            commands::storage_set,
            commands::study_rename_chapter,
            commands::study_rename_topic,
            commands::create_record,
            commands::find_sap_note,
            commands::find_link,
            commands::settings_get,
            commands::settings_update,
            commands::wallpaper_add,
            commands::wallpaper_remove,
            commands::wallpaper_reorder,
            commands::sync_status,
            commands::sync_now,
            commands::conflicts_list,
            commands::conflict_resolve,
            commands::search,
            commands::search_rebuild,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SAP Learning Hub");
}
