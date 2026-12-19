// Types mirroring the Rust structs returned by the Tauri commands (hub-core).
// Field names are snake_case because they are serialised straight from Rust.

export type HubErrorKind =
  | "not_found" | "already_exists" | "invalid" | "too_large" | "locked"
  | "incorrect_pin" | "locked_out" | "sync" | "io" | "git" | "yaml" | "json";

export interface HubError {
  kind: HubErrorKind;
  message: string;
  /** Seconds left in a PIN cool-down (kind = locked_out). */
  seconds: number | null;
}

export interface LockState {
  pin_set: boolean;
  token_set: boolean;
  failed_attempts: number;
  cooldown_s: number;
}

export interface AppStatus {
  setup_complete: boolean;
  unlocked: boolean;
  lock: LockState;
  data_dir: string | null;
  repo: string | null;
  default_data_dir: string;
}

export interface LockScreen {
  display_name: string;
  clock_24h: boolean;
  auto_lock_minutes: number;
  wallpaper_interval_s: number;
  wallpaper_count: number;
}

export interface FirstRun {
  display_name: string;
  pin: string;
  token: string;
  repo: string;
  data_dir: string;
  offline?: boolean;
}

export interface RepoCheck {
  full_name: string;
  private: boolean;
  default_branch: string;
  can_push: boolean;
}

export type Frontmatter = Record<string, unknown>;

export interface HubDocument {
  path: string;
  raw: string;
  frontmatter: Frontmatter;
  has_frontmatter: boolean;
  body: string;
  /** Pass back on save: if the file changed underneath, your text goes to a conflict copy. */
  hash: string;
}

export interface SaveResult {
  path: string;
  hash: string;
  conflict_copy: string | null;
  warning: string | null;
}

export interface Entry {
  path: string;
  name: string;
  is_dir: boolean;
  size: number;
  modified: string | null;
}

export interface TrashItem {
  trash_path: string;
  original_path: string;
  deleted_at: string;
}

export interface Created {
  path: string;
  dir: string;
  body_offset: number;
}

export interface TopicSummary {
  name: string;
  dir: string;
  chapter_count: number;
  modified: string | null;
}

export interface ChapterSummary {
  title: string;
  topic: string;
  dir: string;
  /** The Word file. */
  path: string;
  size: number;
  modified: string | null;
}

export type RecordKind =
  | "sap_note" | "link" | "journal_today" | "journal_day" | "task" | "question"
  | "goal" | "exam" | "syllabus_area" | "book" | "book_category";

export interface Duplicate {
  path: string;
  title: string | null;
}

export type SettingsSection = "profile" | "appearance" | "launchpad" | "sync" | "lock" | "layouts";

export type SyncState = "idle" | "syncing" | "synced" | "failed" | "waiting" | "conflict";
export type SyncErrorKind =
  | "no_internet" | "token_invalid" | "repo_not_found" | "file_too_large"
  | "disk_full" | "merge_conflict" | "not_configured" | "other";

export interface SyncStatus {
  state: SyncState;
  message: string;
  detail: string | null;
  error_kind: SyncErrorKind | null;
  last_synced_at: string | null;
  last_attempt_at: string | null;
  pending_changes: number;
  conflicts: string[];
  pulled: number;
  pushed: number;
}

export interface HistoryEntry {
  at: string;
  result: SyncState;
  trigger: string;
  pulled: number;
  pushed: number;
  duration_ms: number;
  error: string | null;
}

export interface SyncPanel {
  status: SyncStatus;
  history: HistoryEntry[];
  running: boolean;
}

export type SyncEvent =
  | ({ kind: "status" } & SyncStatus)
  | { kind: "pulled"; paths: string[] }
  | { kind: "large_files"; moved: string[]; too_large: string[] };

/** Where files over 50 MB are kept (normally Google Drive). */
export interface LargeFolder {
  path: string | null;
  detected: boolean;
  google_drive: string | null;
}

export interface FsBatch {
  changed: string[];
  external: string[];
}

export interface Conflict {
  path: string;
  copy: string;
  is_text: boolean;
}

export type Resolution =
  | { choice: "keep_mine" }
  | { choice: "keep_theirs" }
  | { choice: "keep_both" }
  | { choice: "merged"; text: string };

export interface SearchFilters {
  kinds?: string[];
  exclude_kinds?: string[];
  topic?: string;
  chapter?: string;
  tag?: string;
  component?: string;
  tcode?: string;
  /** Inclusive YYYY-MM-DD. */
  from?: string;
  to?: string;
}

export interface SearchHit {
  path: string;
  kind: string;
  title: string;
  breadcrumb: string[];
  snippet: string;
  /** [start, end) character ranges inside snippet. */
  highlights: [number, number][];
  /** Section heading the first match sits under (Word heading or Markdown #). */
  section?: string | null;
  /** Approximate page of the first match (from Word's saved page breaks). */
  page?: number | null;
  /** Every place inside the text where the words occur. */
  matches?: SearchMatch[];
  score: number;
}

export interface SearchMatch {
  section: string | null;
  page: number | null;
  snippet: string;
  highlights: [number, number][];
}

export interface SearchFacets {
  kind: Record<string, number>;
  topic: Record<string, number>;
  chapter: Record<string, number>;
  tag: Record<string, number>;
  component: Record<string, number>;
  tcode: Record<string, number>;
  month: Record<string, number>;
}

export interface SearchResult {
  total: number;
  hits: SearchHit[];
  facets: SearchFacets;
  took_ms: number;
}
