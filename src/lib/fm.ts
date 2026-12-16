// Safe readers for frontmatter values (YAML arrives as loosely typed JSON).
import type { Frontmatter } from "./types";

export function str(fm: Frontmatter | undefined, key: string, fallback = ""): string {
  const v = fm?.[key];
  if (v === null || v === undefined) return fallback;
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return fallback;
}

export function num(fm: Frontmatter | undefined, key: string, fallback = 0): number {
  const v = fm?.[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return fallback;
}

export function list(fm: Frontmatter | undefined, key: string): string[] {
  const v = fm?.[key];
  if (Array.isArray(v)) return v.filter((x) => x !== null && x !== undefined).map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x)));
  if (typeof v === "string" && v.trim()) return v.split(",").map((s) => s.trim()).filter(Boolean);
  return [];
}

/** A date-ish frontmatter value as YYYY-MM-DD, or "" when unset. */
export function day(fm: Frontmatter | undefined, key: string): string {
  const s = str(fm, key);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
}

/** Strip wiki-link brackets: "[[account-determination]]" -> "account-determination". */
export function unwiki(s: string): string {
  return s.replace(/^\[\[|\]\]$/g, "").split("|")[0];
}

/** Last path segment without extension. */
export function baseName(path: string): string {
  const name = path.split("/").pop() ?? path;
  return name.replace(/\.[^.]+$/, "");
}

export function parentDir(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

export function titleCase(slug: string): string {
  return slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
