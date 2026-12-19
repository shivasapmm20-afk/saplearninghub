// Typed client for every backend command. Screens import from here only,
// never call `invoke` directly, so the backend contract lives in one place.
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen, type UnlistenFn } from "@tauri-apps/api/event";
import type * as T from "./types";

type Invoke = <R>(cmd: string, args?: Record<string, unknown>) => Promise<R>;
let invoke: Invoke = tauriInvoke;

type Listen = <P>(event: string, cb: (e: { payload: P }) => void) => Promise<UnlistenFn>;
let listen: Listen = tauriListen;

/** Tests and the browser preview swap the transport (and, optionally, the event source). */
export function setTransport(fn: Invoke, events?: Listen) {
  invoke = fn;
  if (events) listen = events;
}

/** True inside the Tauri desktop shell; false in a plain browser (preview, e2e tests). */
export function inTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isHubError(e: unknown): e is T.HubError {
  return typeof e === "object" && e !== null && "kind" in e && "message" in e;
}

export const EVENTS = {
  sync: "hub://sync",
  fs: "hub://fs",
  searchReady: "hub://search-ready",
} as const;

export const api = {
  // app + lock screen
  appStatus: () => invoke<T.AppStatus>("app_status"),
  lockScreen: () => invoke<T.LockScreen>("lock_screen"),
  lockScreenWallpaper: (index: number) => invoke<string | null>("lock_screen_wallpaper", { index }),
  unlock: (pin: string) => invoke<T.AppStatus>("unlock", { pin }),
  lock: () => invoke<void>("lock"),
  setupFirstRun: (args: T.FirstRun) => invoke<T.AppStatus>("setup_first_run", { args }),
  checkGithub: (token: string, repo: string) => invoke<T.RepoCheck>("check_github", { token, repo }),
  changePin: (oldPin: string, newPin: string) => invoke<void>("change_pin", { oldPin, newPin }),
  resetPin: (token: string, newPin: string) => invoke<T.AppStatus>("reset_pin", { token, newPin }),
  replaceToken: (pin: string, token: string) => invoke<void>("replace_token", { pin, token }),

  // files
  readFile: (path: string) => invoke<T.HubDocument>("read_file", { path }),
  saveBody: (path: string, body: string, hash?: string) => invoke<T.SaveResult>("save_body", { path, body, hash }),
  writeFile: (path: string, raw: string, hash?: string) => invoke<T.SaveResult>("write_file", { path, raw, hash }),
  setFields: (path: string, fields: T.Frontmatter) => invoke<T.SaveResult>("set_fields", { path, fields }),
  listDir: (path: string) => invoke<T.Entry[]>("list_dir", { path }),
  deletePath: (path: string) => invoke<string>("delete_path", { path }),
  listTrash: () => invoke<T.TrashItem[]>("list_trash"),
  restoreTrash: (trashPath: string) => invoke<string>("restore_trash", { trashPath }),
  openExternal: (path: string) => invoke<void>("open_external", { path }),
  revealInExplorer: (path: string) => invoke<void>("reveal_in_explorer", { path }),
  openUrl: (url: string) => invoke<void>("open_url", { url }),

  // profile photo (data URL; readable before unlock for the lock screen)
  profilePhoto: () => invoke<string | null>("profile_photo"),
  profilePhotoSet: (sourcePath: string) => invoke<string | null>("profile_photo_set", { sourcePath }),
  profilePhotoRemove: () => invoke<void>("profile_photo_remove"),

  // large files (over 50 MB) kept in Google Drive
  storageGet: () => invoke<T.LargeFolder>("storage_get"),
  storageSet: (path: string | null) => invoke<T.LargeFolder>("storage_set", { path }),

  // study (Word chapters)
  studyListTopics: () => invoke<T.TopicSummary[]>("study_list_topics"),
  studyListChapters: (topicDir: string) => invoke<T.ChapterSummary[]>("study_list_chapters", { topicDir }),
  studyCreateTopic: (name: string) => invoke<T.TopicSummary>("study_create_topic", { name }),
  /** Creates `<Chapter>.docx` and opens it in Word unless open === false. */
  studyCreateChapter: (topic: string, title: string, open = true) =>
    invoke<T.Created>("study_create_chapter", { topic, title, open }),
  /** Copies an existing .docx from this PC in as `<Chapter>.docx` (the original stays where it is). */
  studyImportChapter: (topic: string, title: string, sourcePath: string, open = true) =>
    invoke<T.Created>("study_import_chapter", { topic, title, sourcePath, open }),
  studyRenameChapter: (chapterDir: string, newTitle: string) =>
    invoke<T.ChapterSummary>("study_rename_chapter", { chapterDir, newTitle }),
  studyRenameTopic: (topicDir: string, newName: string) => invoke<T.TopicSummary>("study_rename_topic", { topicDir, newName }),

  // other modules
  createRecord: (kind: T.RecordKind, args: Record<string, unknown> = {}) => invoke<T.Created>("create_record", { kind, args }),
  findSapNote: (noteNo: string) => invoke<T.Duplicate | null>("find_sap_note", { noteNo }),
  findLink: (url: string) => invoke<T.Duplicate[]>("find_link", { url }),

  // settings
  settingsGet: (section: T.SettingsSection) => invoke<T.Frontmatter>("settings_get", { section }),
  settingsUpdate: (section: T.SettingsSection, patch: T.Frontmatter) => invoke<T.Frontmatter>("settings_update", { section, patch }),
  wallpaperAdd: (sourcePath: string) => invoke<string[]>("wallpaper_add", { sourcePath }),
  wallpaperRemove: (path: string) => invoke<string[]>("wallpaper_remove", { path }),
  wallpaperReorder: (paths: string[]) => invoke<string[]>("wallpaper_reorder", { paths }),

  // sync
  syncStatus: () => invoke<T.SyncPanel>("sync_status"),
  syncNow: () => invoke<void>("sync_now"),
  conflictsList: () => invoke<T.Conflict[]>("conflicts_list"),
  conflictResolve: (copy: string, resolution: T.Resolution) => invoke<string>("conflict_resolve", { copy, resolution }),

  // search
  // Journal was removed from the app in 0.1.9: its files stay in the data repo but never show in search.
  search: (query: string, filters: T.SearchFilters = {}, offset = 0, limit = 50) =>
    invoke<T.SearchResult>("search", { query, filters: { exclude_kinds: ["journal"], ...filters }, offset, limit }),
  searchRebuild: () => invoke<number>("search_rebuild"),
};

export function onSync(cb: (e: T.SyncEvent) => void): Promise<UnlistenFn> {
  return listen<T.SyncEvent>(EVENTS.sync, (e) => cb(e.payload));
}
export function onFsChange(cb: (b: T.FsBatch) => void): Promise<UnlistenFn> {
  return listen<T.FsBatch>(EVENTS.fs, (e) => cb(e.payload));
}
export function onSearchReady(cb: (docs: number) => void): Promise<UnlistenFn> {
  return listen<number>(EVENTS.searchReady, (e) => cb(e.payload));
}

/** Split a search snippet into plain and highlighted parts for rendering. */
export function highlightParts(snippet: string, ranges: [number, number][]): { text: string; hit: boolean }[] {
  const chars = Array.from(snippet);
  const parts: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    if (a < at) continue;
    if (a > at) parts.push({ text: chars.slice(at, a).join(""), hit: false });
    parts.push({ text: chars.slice(a, b).join(""), hit: true });
    at = b;
  }
  if (at < chars.length) parts.push({ text: chars.slice(at).join(""), hit: false });
  return parts;
}

/** Short top-bar chip text for a sync status. */
export function chipText(s: T.SyncStatus): string {
  switch (s.state) {
    case "syncing": return "Syncing…";
    case "synced": return "Synced";
    case "failed": return "Sync failed";
    case "waiting": return s.pending_changes > 0 ? `${s.pending_changes} waiting` : "Waiting";
    case "conflict": return `${s.conflicts.length} conflict${s.conflicts.length === 1 ? "" : "s"}`;
    default: return "Not synced yet";
  }
}
