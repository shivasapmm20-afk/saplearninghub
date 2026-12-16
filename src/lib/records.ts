// Loading module records (Markdown files) from the data folder.
import { api } from "./api";
import type { Frontmatter } from "./types";

export interface Rec {
  path: string;
  fm: Frontmatter;
  body: string;
  hash: string;
  modified: string | null;
}

/** All .md files under `dir` (recursive), skipping `_*.md` system files unless asked. */
export async function listMarkdown(dir: string, opts: { system?: boolean; depth?: number } = {}): Promise<{ path: string; modified: string | null }[]> {
  const depth = opts.depth ?? 6;
  let entries;
  try {
    entries = await api.listDir(dir);
  } catch {
    return [];
  }
  const files = entries
    .filter((e) => !e.is_dir && e.name.endsWith(".md") && (opts.system || !e.name.startsWith("_")) && !/\(conflict \d{4}/.test(e.name))
    .map((e) => ({ path: e.path, modified: e.modified }));
  if (depth <= 0) return files;
  const sub = await Promise.all(
    entries.filter((e) => e.is_dir && e.name !== "attachments" && !e.name.startsWith("_")).map((e) => listMarkdown(e.path, { ...opts, depth: depth - 1 })),
  );
  return files.concat(...sub);
}

export async function loadRecords(dir: string, opts: { depth?: number } = {}): Promise<Rec[]> {
  const files = await listMarkdown(dir, opts);
  const docs = await Promise.all(
    files.map(async (f) => {
      try {
        const d = await api.readFile(f.path);
        return { path: d.path, fm: d.frontmatter, body: d.body, hash: d.hash, modified: f.modified } as Rec;
      } catch {
        return null;
      }
    }),
  );
  return docs.filter((d): d is Rec => d !== null);
}

export async function loadOne(path: string): Promise<Rec | null> {
  try {
    const d = await api.readFile(path);
    return { path: d.path, fm: d.frontmatter, body: d.body, hash: d.hash, modified: null };
  } catch {
    return null;
  }
}
