// Module registry: one entry per launchpad tile / side-nav item.
import type { IconName } from "./icons";

export type ModuleId =
  | "dashboard" | "study" | "syllabus" | "exams" | "goals" | "sap-notes" | "interview"
  | "tasks" | "journal" | "books" | "links" | "search" | "settings";

export interface ModuleDef {
  id: ModuleId;
  label: string;
  icon: IconName;
  /** Windows 8 palette colour for the tile. */
  color: string;
  group: "Study" | "Plan";
}

export const MODULES: ModuleDef[] = [
  { id: "study", label: "Study", icon: "book", color: "#00aba9", group: "Study" },
  { id: "exams", label: "Exam", icon: "flag", color: "#7b2fd0", group: "Study" },
  { id: "syllabus", label: "Syllabus", icon: "tree", color: "#f09609", group: "Study" },
  { id: "interview", label: "Interview prep", icon: "quiz", color: "#e3008c", group: "Study" },
  { id: "sap-notes", label: "SAP Notes", icon: "note", color: "#339933", group: "Study" },
  { id: "dashboard", label: "Dashboard", icon: "grid", color: "#1ba1e2", group: "Plan" },
  { id: "tasks", label: "Tasks", icon: "check", color: "#d24726", group: "Plan" },
  { id: "journal", label: "Journal", icon: "pen", color: "#8cbf26", group: "Plan" },
  { id: "links", label: "Links", icon: "link", color: "#a05000", group: "Plan" },
  { id: "books", label: "Books", icon: "library", color: "#2d89ef", group: "Plan" },
  { id: "goals", label: "Goals", icon: "target", color: "#9f00a7", group: "Plan" },
  { id: "search", label: "Search", icon: "search", color: "#1e7145", group: "Plan" },
  { id: "settings", label: "Settings", icon: "gear", color: "#525252", group: "Plan" },
];

export const MODULE = Object.fromEntries(MODULES.map((m) => [m.id, m])) as Record<ModuleId, ModuleDef>;

/** Side navigation order and labels (prototype). */
export const NAV: { id: ModuleId; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "study", label: "Study" },
  { id: "syllabus", label: "Syllabus" },
  { id: "exams", label: "Exam & goals" },
  { id: "sap-notes", label: "SAP Notes" },
  { id: "interview", label: "Interview prep" },
  { id: "tasks", label: "Tasks & calendar" },
  { id: "journal", label: "Journal" },
  { id: "books", label: "Books" },
  { id: "links", label: "Links" },
  { id: "search", label: "Search" },
];

export const TAB_LABEL: Partial<Record<ModuleId, string>> = {
  exams: "Exam & goals",
  goals: "Exam & goals",
  tasks: "Tasks & calendar",
};

export function isModuleId(s: unknown): s is ModuleId {
  return typeof s === "string" && s in MODULE;
}

export type TileSize = "small" | "medium" | "wide";
export interface TileConf {
  module: ModuleId;
  size: TileSize;
  color?: string;
}

/** Spec 6.2 default layout (also seeded in _settings/launchpad.md). */
export const DEFAULT_TILES: TileConf[] = [
  { module: "study", size: "wide" },
  { module: "exams", size: "medium" },
  { module: "syllabus", size: "medium" },
  { module: "interview", size: "medium" },
  { module: "sap-notes", size: "medium" },
  { module: "dashboard", size: "wide" },
  { module: "tasks", size: "medium" },
  { module: "journal", size: "medium" },
  { module: "links", size: "small" },
  { module: "books", size: "small" },
  { module: "goals", size: "small" },
  { module: "search", size: "small" },
  { module: "settings", size: "small" },
];

export const TILE_COLOURS = ["#00aba9", "#7b2fd0", "#f09609", "#e3008c", "#339933", "#1ba1e2", "#d24726", "#8cbf26", "#a05000", "#2d89ef", "#9f00a7", "#1e7145", "#525252"];

export const ACCENTS: [string, string][] = [
  ["Teal", "#0f8b8d"],
  ["Purple", "#6b4fbb"],
  ["Orange", "#d9622b"],
  ["SAP Blue", "#0a6ed1"],
  ["Green", "#2e8540"],
  ["Pink", "#c2185b"],
];

/** Which module a record type belongs to (for the sidebar highlight and Back). */
export function recordModule(type: string): ModuleId {
  switch (type) {
    case "sap-note": return "sap-notes";
    case "question": return "interview";
    case "goal": case "exam": return "exams";
    case "link": return "links";
    case "book": return "books";
    case "task": return "tasks";
    case "journal": return "journal";
    case "syllabus": return "syllabus";
    default: return "search";
  }
}
