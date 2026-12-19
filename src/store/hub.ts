// One Zustand store shared by every tab, tile and pane (spec 6.3): an edit in
// one tab shows up everywhere because all screens read the same collections.
import { create } from "zustand";
import type { ReactNode } from "react";
import { api, isHubError } from "../lib/api";
import { loadOne, loadRecords, type Rec } from "../lib/records";
import type { AppStatus, ChapterSummary, Entry, Frontmatter, SettingsSection, SyncPanel, SyncStatus, TopicSummary } from "../lib/types";
import { DEFAULT_TILES, isModuleId, MODULE, TAB_LABEL, type ModuleId, type TileConf } from "../app/modules";
import type { IconName } from "../app/icons";
import { baseName, str } from "../lib/fm";
import { ymd } from "../lib/dates";

// ------------------------------------------------------------------ views + tabs

export type View =
  | { kind: "module"; module: ModuleId; section?: string }
  | { kind: "topic"; dir: string; name: string }
  | { kind: "chapter"; path: string; title: string; topic: string; dir: string }
  | { kind: "new-chapter"; topic?: string }
  | { kind: "record"; path: string; title: string; type: string };

export interface Tab {
  id: string;
  view: View;
  history: View[];
}

export type OpenMode = "nav" | "tab" | "background" | "split";

const RECORD_ICON: Record<string, IconName> = {
  "sap-note": "note", question: "quiz", goal: "target", exam: "flag", link: "link", book: "library", task: "check", journal: "pen", syllabus: "tree",
};

export function viewKey(v: View): string {
  switch (v.kind) {
    case "module": return `m:${v.module === "goals" ? "exams" : v.module}`;
    case "topic": return `t:${v.dir}`;
    case "chapter": return `c:${v.path}`;
    case "new-chapter": return "new-chapter";
    case "record": return `r:${v.path}`;
  }
}

export function viewMeta(v: View): { title: string; icon: IconName } {
  switch (v.kind) {
    case "module": return { title: TAB_LABEL[v.module] ?? MODULE[v.module].label, icon: MODULE[v.module].icon };
    case "topic": return { title: v.name, icon: "layers" };
    case "chapter": return { title: `${v.title}.docx`, icon: "note" };
    case "new-chapter": return { title: "New chapter", icon: "plus" };
    case "record": return { title: v.title, icon: RECORD_ICON[v.type] ?? "note" };
  }
}

export const moduleView = (module: ModuleId, section?: string): View => ({ kind: "module", module, section });

export function recordView(r: { path: string; fm: Frontmatter }): View {
  const type = str(r.fm, "type");
  const title =
    type === "sap-note" ? `Note ${str(r.fm, "note_no")}` :
    type === "journal" ? str(r.fm, "date", baseName(r.path)) :
    type === "question" ? str(r.fm, "question", baseName(r.path)) :
    type === "exam" ? str(r.fm, "code", baseName(r.path)) :
    str(r.fm, "title", baseName(r.path));
  return { kind: "record", path: r.path, title: title.length > 40 ? `${title.slice(0, 38)}…` : title, type };
}

let tabSeq = 0;
const newId = () => `t${Date.now().toString(36)}${(tabSeq++).toString(36)}`;

// ------------------------------------------------------------------ data

export interface HubData {
  topics: TopicSummary[];
  chapters: ChapterSummary[];
  notes: Rec[];
  links: Rec[];
  journal: Rec[];
  tasks: Rec[];
  questions: Rec[];
  sessions: Rec[];
  schedule: Rec | null;
  goals: Rec[];
  exams: Rec[];
  syllabus: Rec[];
  books: Rec[];
  bookDirs: string[];
}

export type Collection = "study" | "notes" | "links" | "journal" | "tasks" | "interview" | "goals" | "exams" | "books";

export const COLLECTION_DIR: Record<Collection, string> = {
  goals: "01-goals",
  exams: "02-exams",
  study: "03-study",
  notes: "04-sap-notes",
  links: "05-links",
  journal: "06-journal",
  interview: "07-interview",
  books: "08-books",
  tasks: "09-tasks",
};

const EMPTY: HubData = {
  topics: [], chapters: [], notes: [], links: [], journal: [], tasks: [], questions: [], sessions: [], schedule: null,
  goals: [], exams: [], syllabus: [], books: [], bookDirs: [],
};

async function walkDirs(dir: string, depth = 4): Promise<string[]> {
  if (depth < 0) return [];
  let entries: Entry[];
  try {
    entries = await api.listDir(dir);
  } catch {
    return [];
  }
  const dirs = entries.filter((e) => e.is_dir && e.name !== "attachments" && !e.name.startsWith("_"));
  const nested = await Promise.all(dirs.map((d) => walkDirs(d.path, depth - 1)));
  return dirs.map((d) => d.path).concat(...nested);
}

async function loadCollection(c: Collection): Promise<Partial<HubData>> {
  switch (c) {
    case "study": {
      const topics = await api.studyListTopics().catch(() => [] as TopicSummary[]);
      const chapters = (await Promise.all(topics.map((t) => api.studyListChapters(t.dir).catch(() => [] as ChapterSummary[])))).flat();
      return { topics, chapters };
    }
    case "notes": return { notes: await loadRecords("04-sap-notes", { depth: 0 }) };
    case "links": return { links: await loadRecords("05-links", { depth: 0 }) };
    case "journal": return { journal: await loadRecords("06-journal", { depth: 1 }) };
    case "tasks": return { tasks: await loadRecords("09-tasks", { depth: 1 }) };
    case "goals": return { goals: await loadRecords("01-goals", { depth: 0 }) };
    case "interview": {
      const [questions, sessions, schedule] = await Promise.all([
        loadRecords("07-interview/questions", { depth: 3 }),
        loadRecords("07-interview/sessions", { depth: 0 }),
        loadOne("07-interview/_schedule.md"),
      ]);
      return { questions, sessions, schedule };
    }
    case "exams": {
      const all = await loadRecords("02-exams", { depth: 2 });
      return {
        exams: all.filter((r) => str(r.fm, "type") === "exam"),
        syllabus: all.filter((r) => str(r.fm, "type") === "syllabus").sort((a, b) => Number(a.fm.order ?? 0) - Number(b.fm.order ?? 0)),
      };
    }
    case "books": {
      const [books, bookDirs] = await Promise.all([loadRecords("08-books", { depth: 4 }), walkDirs("08-books")]);
      return { books, bookDirs };
    }
  }
}

export function collectionsFor(paths: string[]): Collection[] {
  const out = new Set<Collection>();
  for (const p of paths) {
    for (const [c, dir] of Object.entries(COLLECTION_DIR) as [Collection, string][]) {
      if (p === dir || p.startsWith(`${dir}/`)) out.add(c);
    }
  }
  return [...out];
}

// ------------------------------------------------------------------ settings

export interface Settings {
  appearance: Frontmatter;
  profile: Frontmatter;
  launchpad: Frontmatter;
  lock: Frontmatter;
  sync: Frontmatter;
  layouts: Frontmatter;
}

const DEFAULT_SETTINGS: Settings = {
  appearance: { home_layout: "metro", theme: "system", accent: "#0a6ed1", tiles_keep_colours: true, font_size: "m", density: "comfortable", clock_24h: true },
  profile: { display_name: "Shiva Arul", role: "SAP MM Consultant", target_exam: "C_TS452", exam_date: null },
  launchpad: { tiles: DEFAULT_TILES },
  lock: { auto_lock_minutes: 15, wallpaper_interval_s: 8, wallpapers: [] },
  sync: { auto_sync: true, push_delay_s: 5, pull_interval_s: 60 },
  layouts: { layouts: [] },
};

export function tilesFrom(launchpad: Frontmatter): TileConf[] {
  const raw = Array.isArray(launchpad.tiles) ? launchpad.tiles : [];
  const tiles = raw
    .map((t) => t as Record<string, unknown>)
    .filter((t) => isModuleId(t.module) && t.module !== "journal") // Journal was removed in 0.1.9
    .map((t) => ({ module: t.module as ModuleId, size: (["small", "medium", "wide"].includes(String(t.size)) ? t.size : "medium") as TileConf["size"], color: typeof t.color === "string" ? t.color : undefined }))
    // Syllabus and Goals now live inside the Exam module: old layouts show one Exam tile
    .map((t) => (t.module === "syllabus" || t.module === "goals" ? { ...t, module: "exams" as ModuleId } : t))
    .filter((t, i, all) => all.findIndex((x) => x.module === t.module) === i);
  return tiles.length ? tiles : DEFAULT_TILES;
}

// ------------------------------------------------------------------ misc UI state

export interface Toast {
  id: number;
  text: string;
  tone?: "ok" | "bad" | "info";
  action?: { label: string; run: () => void };
}

export interface MenuItem {
  label?: string;
  icon?: IconName;
  kbd?: string;
  run?: () => void;
  /** Free-form content row (tile size / colour pickers). */
  render?: () => ReactNode;
  heading?: boolean;
  divider?: boolean;
  danger?: boolean;
}

export interface Timer {
  path: string;
  title: string;
  section: string;
  project: string;
  startedAt: number;
}

export interface Notice {
  id: string;
  text: string;
  at: number;
  view?: View;
  read?: boolean;
}

// ------------------------------------------------------------------ store

interface HubState {
  status: AppStatus | null;
  bootError: string | null;
  settings: Settings;
  data: HubData;
  loaded: Partial<Record<Collection, boolean>>;
  sync: SyncPanel | null;
  searchDocs: number | null;

  tabs: Tab[];
  active: string | null;
  split: string[];
  quickSearch: boolean;
  menu: { x: number; y: number; title?: string; items: MenuItem[] } | null;
  toasts: Toast[];
  timer: Timer | null;
  notices: Notice[];
  /** Bumps whenever a file changes underneath (external edit or pull). */
  fsTick: number;

  setStatus(s: AppStatus): void;
  refreshStatus(): Promise<void>;
  loadSettings(): Promise<void>;
  /** Profile photo as a data URL, or null for initials. */
  photo: string | null;
  loadPhoto(): Promise<void>;
  updateSettings(section: SettingsSection, patch: Frontmatter): Promise<void>;
  reload(...c: Collection[]): Promise<void>;
  ensure(...c: Collection[]): void;
  patchRecord(path: string, fm: Frontmatter, body?: string, hash?: string): void;
  setSync(s: SyncStatus): void;
  loadSync(): Promise<void>;

  open(view: View, mode?: OpenMode, fromTab?: string): void;
  back(tabId: string): void;
  activate(id: string): void;
  closeTab(id: string): void;
  moveTab(id: string, toIndex: number): void;
  splitWith(id: string): void;
  closePane(id: string): void;
  setTabs(views: View[], split?: boolean): void;

  toast(text: string, tone?: Toast["tone"], action?: Toast["action"]): void;
  dropToast(id: number): void;
  showMenu(x: number, y: number, items: MenuItem[], title?: string): void;
  hideMenu(): void;
  setQuickSearch(open: boolean): void;
  startTimer(t: Omit<Timer, "startedAt">): void;
  stopTimer(): Promise<number>;
  notify(n: Omit<Notice, "at" | "read">): void;
  markNoticesRead(): void;
  lock(): Promise<void>;
}

const TAB_KEY = "hub.tabs.v1";
const TIMER_KEY = "hub.timer.v1";

function saveTabs(s: { tabs: Tab[]; active: string | null; split: string[] }) {
  try {
    localStorage.setItem(TAB_KEY, JSON.stringify({ tabs: s.tabs.map((t) => ({ ...t, history: t.history.slice(-10) })), active: s.active, split: s.split }));
  } catch {
    /* storage full or unavailable: tabs simply won't be restored */
  }
}

function restoreTabs(): { tabs: Tab[]; active: string | null; split: string[] } {
  try {
    const raw = JSON.parse(localStorage.getItem(TAB_KEY) ?? "null");
    if (raw && Array.isArray(raw.tabs)) {
      const tabs = (raw.tabs as Tab[]).filter((t) => t && t.view && (t.view.kind !== "module" || isModuleId(t.view.module)));
      const ids = new Set(tabs.map((t) => t.id));
      return { tabs, active: ids.has(raw.active) ? raw.active : tabs[0]?.id ?? null, split: (raw.split ?? []).filter((x: string) => ids.has(x)) };
    }
  } catch {
    /* ignore corrupt state */
  }
  return { tabs: [], active: null, split: [] };
}

function restoreTimer(): Timer | null {
  try {
    return JSON.parse(localStorage.getItem(TIMER_KEY) ?? "null");
  } catch {
    return null;
  }
}

let toastSeq = 0;
const inflight = new Map<Collection, Promise<void>>();

export const useHub = create<HubState>((set, get) => {
  const commitTabs = (patch: Partial<Pick<HubState, "tabs" | "active" | "split">>) => {
    set(patch);
    const s = get();
    saveTabs(s);
  };

  return {
    status: null,
    bootError: null,
    settings: DEFAULT_SETTINGS,
    photo: null,
    loadPhoto: async () => set({ photo: await api.profilePhoto().catch(() => null) }),
    data: EMPTY,
    loaded: {},
    sync: null,
    searchDocs: null,
    ...restoreTabs(),
    quickSearch: false,
    menu: null,
    toasts: [],
    timer: restoreTimer(),
    notices: [],
    fsTick: 0,

    setStatus: (status) => set({ status }),
    refreshStatus: async () => {
      try {
        set({ status: await api.appStatus(), bootError: null });
      } catch (e) {
        set({ bootError: isHubError(e) ? e.message : String(e) });
      }
    },

    loadSettings: async () => {
      const sections: (keyof Settings)[] = ["appearance", "profile", "launchpad", "lock", "sync", "layouts"];
      const got = await Promise.all(sections.map((s) => api.settingsGet(s).catch(() => ({}) as Frontmatter)));
      const next = { ...DEFAULT_SETTINGS } as Settings;
      sections.forEach((s, i) => (next[s] = { ...DEFAULT_SETTINGS[s], ...got[i] }));
      set({ settings: next });
      void get().loadPhoto();
    },
    updateSettings: async (section, patch) => {
      // optimistic: the UI switches instantly, the file follows
      set((s) => ({ settings: { ...s.settings, [section]: { ...s.settings[section], ...patch } } }));
      try {
        const saved = await api.settingsUpdate(section, patch);
        set((s) => ({ settings: { ...s.settings, [section]: { ...DEFAULT_SETTINGS[section], ...saved } } }));
      } catch (e) {
        get().toast(`Couldn't save the setting: ${isHubError(e) ? e.message : String(e)}`, "bad");
      }
    },

    reload: async (...cs) => {
      await Promise.all(
        cs.map((c) => {
          const run = loadCollection(c)
            .then((part) => set((s) => ({ data: { ...s.data, ...part }, loaded: { ...s.loaded, [c]: true } })))
            .catch(() => set((s) => ({ loaded: { ...s.loaded, [c]: true } })))
            .finally(() => inflight.delete(c));
          inflight.set(c, run);
          return run;
        }),
      );
    },
    ensure: (...cs) => {
      const { loaded, reload } = get();
      const todo = cs.filter((c) => !loaded[c] && !inflight.has(c));
      if (todo.length) void reload(...todo);
    },
    patchRecord: (path, fm, body, hash) => {
      const fix = (xs: Rec[]) => xs.map((r) => (r.path === path ? { ...r, fm: { ...r.fm, ...fm }, body: body ?? r.body, hash: hash ?? r.hash } : r));
      set((s) => ({
        data: {
          ...s.data,
          notes: fix(s.data.notes), links: fix(s.data.links), journal: fix(s.data.journal), tasks: fix(s.data.tasks),
          questions: fix(s.data.questions), goals: fix(s.data.goals), exams: fix(s.data.exams), syllabus: fix(s.data.syllabus), books: fix(s.data.books),
        },
      }));
    },

    setSync: (status) => set((s) => ({ sync: { history: s.sync?.history ?? [], running: status.state === "syncing", status } })),
    loadSync: async () => {
      try {
        set({ sync: await api.syncStatus() });
      } catch {
        /* locked or not set up */
      }
    },

    open: (view, mode = "tab", fromTab) => {
      const { tabs, active, split } = get();
      const key = viewKey(view);
      const existing = tabs.find((t) => viewKey(t.view) === key);
      if (mode === "nav") {
        const id = fromTab ?? active;
        const cur = tabs.find((t) => t.id === id);
        if (cur) {
          if (viewKey(cur.view) === key) return;
          commitTabs({ tabs: tabs.map((t) => (t.id === cur.id ? { ...t, view, history: [...t.history, t.view] } : t)), active: cur.id });
          return;
        }
        mode = "tab";
      }
      if (mode === "split") {
        const target = existing ?? { id: newId(), view, history: [] };
        const nextTabs = existing ? tabs : [...tabs, target];
        let nextSplit = split.length ? [...split] : active ? [active] : [];
        if (!nextSplit.includes(target.id)) nextSplit.push(target.id);
        nextSplit = nextSplit.slice(-3);
        if (nextSplit.length < 2) nextSplit = [];
        commitTabs({ tabs: nextTabs, split: nextSplit, active: target.id });
        return;
      }
      if (existing) {
        if (mode !== "background") get().activate(existing.id);
        return;
      }
      const tab: Tab = { id: newId(), view, history: [] };
      if (mode === "background") {
        commitTabs({ tabs: [...tabs, tab] });
        get().toast(`${viewMeta(view).title} opened in a new tab · ${tabs.length + 1} tabs open`, "info");
        return;
      }
      // a tab opened while split view is showing replaces the focused pane
      const nextSplit = split.length && active && split.includes(active) ? split.map((x) => (x === active ? tab.id : x)) : split;
      commitTabs({ tabs: [...tabs, tab], active: tab.id, split: nextSplit });
    },
    back: (tabId) => {
      const { tabs } = get();
      commitTabs({
        tabs: tabs.map((t) => {
          if (t.id !== tabId || !t.history.length) return t;
          const history = t.history.slice(0, -1);
          return { ...t, view: t.history[t.history.length - 1], history };
        }),
      });
    },
    activate: (id) => {
      const { split, active } = get();
      if (split.length && !split.includes(id) && active && split.includes(active)) {
        commitTabs({ active: id, split: split.map((x) => (x === active ? id : x)) });
      } else commitTabs({ active: id });
    },
    closeTab: (id) => {
      const { tabs, active, split } = get();
      const i = tabs.findIndex((t) => t.id === id);
      if (i < 0) return;
      const rest = tabs.filter((t) => t.id !== id);
      let nextSplit = split.filter((x) => x !== id);
      if (nextSplit.length < 2) nextSplit = [];
      const nextActive = active === id ? (nextSplit[0] ?? rest[Math.min(i, rest.length - 1)]?.id ?? null) : active;
      commitTabs({ tabs: rest, active: nextActive, split: nextSplit });
    },
    moveTab: (id, toIndex) => {
      const { tabs } = get();
      const from = tabs.findIndex((t) => t.id === id);
      if (from < 0) return;
      const next = [...tabs];
      const [t] = next.splice(from, 1);
      next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, t);
      commitTabs({ tabs: next });
    },
    splitWith: (id) => {
      const { split, active, tabs } = get();
      if (split.includes(id)) return;
      let base = split.length ? [...split] : active && active !== id ? [active] : [];
      if (!base.length) {
        const other = tabs.find((t) => t.id !== id);
        if (!other) return;
        base = [other.id];
      }
      commitTabs({ split: [...base, id].slice(-3), active: id });
    },
    closePane: (id) => {
      const { split } = get();
      let next = split.filter((x) => x !== id);
      if (next.length < 2) next = [];
      commitTabs({ split: next, active: next[0] ?? get().active });
    },
    setTabs: (views, asSplit = false) => {
      const tabs = views.map((view) => ({ id: newId(), view, history: [] }));
      commitTabs({ tabs, active: tabs[0]?.id ?? null, split: asSplit && tabs.length > 1 ? tabs.slice(0, 3).map((t) => t.id) : [] });
    },

    toast: (text, tone, action) => {
      const id = ++toastSeq;
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone, action }] }));
      setTimeout(() => get().dropToast(id), action ? 6000 : 3200);
    },
    dropToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    showMenu: (x, y, items, title) => set({ menu: { x, y, items, title } }),
    hideMenu: () => set({ menu: null }),
    setQuickSearch: (quickSearch) => set({ quickSearch }),

    startTimer: (t) => {
      const timer = { ...t, startedAt: Date.now() };
      localStorage.setItem(TIMER_KEY, JSON.stringify(timer));
      set({ timer });
    },
    stopTimer: async () => {
      const t = get().timer;
      if (!t) return 0;
      localStorage.removeItem(TIMER_KEY);
      set({ timer: null });
      const minutes = Math.max(1, Math.round((Date.now() - t.startedAt) / 60000));
      try {
        const doc = await api.readFile(t.path);
        const spent = Number(doc.frontmatter.minutes_spent ?? 0) + minutes;
        await api.setFields(t.path, { minutes_spent: spent, updated: new Date().toISOString() });
        get().patchRecord(t.path, { minutes_spent: spent });
        if (t.section === "study") {
          // Study time also counts toward today's journal minutes (spec 9.7, 9.10)
          const j = await api.createRecord("journal_today");
          const jd = await api.readFile(j.path);
          await api.setFields(j.path, { minutes: Number(jd.frontmatter.minutes ?? 0) + minutes });
          void get().reload("journal");
        }
        get().toast(`Logged ${minutes} min on “${t.title}”`, "ok");
      } catch (e) {
        get().toast(`Couldn't log the time: ${isHubError(e) ? e.message : String(e)}`, "bad");
      }
      return minutes;
    },
    notify: (n) => set((s) => (s.notices.some((x) => x.id === n.id) ? s : { notices: [{ ...n, at: Date.now() }, ...s.notices].slice(0, 30) })),
    markNoticesRead: () => set((s) => ({ notices: s.notices.map((n) => ({ ...n, read: true })) })),

    lock: async () => {
      try {
        await api.lock();
      } finally {
        set({ menu: null, quickSearch: false });
        await get().refreshStatus();
      }
    },
  };
});

export const todayKey = () => ymd(new Date());
