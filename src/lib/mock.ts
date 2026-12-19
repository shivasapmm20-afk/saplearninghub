// In-memory stand-in for the Rust backend, used only when the UI runs in a plain
// browser (design preview, screenshots, Playwright tests). The desktop app never
// loads this file. Sample content is illustrative SAP MM material, not user data.
import type * as T from "./types";
import { addDays, ymd } from "./dates";

interface MFile {
  fm: T.Frontmatter | null;
  body: string;
  size: number;
  modified: string;
  hash: number;
}

const files = new Map<string, MFile>();
const dirs = new Set<string>();
const trash = new Map<string, { original: string; file: MFile[] ; paths: string[]; at: string }>();
let seq = 1;
const listeners = new Map<string, Set<(e: { payload: unknown }) => void>>();
const now = () => new Date();
const iso = (d = now()) => d.toISOString().slice(0, 19);

function addDir(p: string) {
  const parts = p.split("/");
  for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
}
function put(path: string, fm: T.Frontmatter | null, body = "", modified = iso(), size?: number) {
  addDir(path.split("/").slice(0, -1).join("/"));
  files.set(path, { fm, body, modified, size: size ?? body.length + 200, hash: seq++ });
}
function emit(event: string, payload: unknown) {
  listeners.get(event)?.forEach((cb) => cb({ payload }));
}
function err(kind: T.HubErrorKind, message: string, seconds: number | null = null): T.HubError {
  return { kind, message, seconds };
}
function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "untitled";
}
function ago(days: number, h = 10, m = 0) {
  const d = addDays(now(), -days);
  d.setHours(h, m, 0, 0);
  return iso(d);
}
function rawOf(f: MFile) {
  if (!f.fm) return f.body;
  const y = Object.entries(f.fm).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n");
  return `---\n${y}\n---\n${f.body}`;
}
function doc(path: string): T.HubDocument {
  const f = files.get(path);
  if (!f) throw err("not_found", `${path} not found`);
  return { path, raw: rawOf(f), frontmatter: f.fm ?? {}, has_frontmatter: !!f.fm, body: f.body, hash: String(f.hash) };
}

// ------------------------------------------------------------------ seed

const state = {
  setup: true,
  photo: null as string | null,
  unlocked: false,
  pin: "1234",
  fails: 0,
  settings: {
    profile: { type: "settings-profile", display_name: "Shiva Arul", role: "SAP MM Consultant", target_exam: "C_TS452", exam_date: ymd(addDays(now(), 41)) },
    appearance: { type: "settings-appearance", home_layout: "metro", theme: "light", accent: "#0a6ed1", tiles_keep_colours: true, font_size: "m", density: "comfortable", clock_24h: true },
    launchpad: { type: "settings-launchpad" },
    lock: { type: "settings-lock", auto_lock_minutes: 15, wallpaper_interval_s: 8, wallpapers: [] },
    sync: { type: "settings-sync", auto_sync: true, push_delay_s: 5, pull_interval_s: 60 },
    layouts: { type: "settings-layouts", layouts: [] },
  } as Record<string, T.Frontmatter>,
  sync: {
    state: "synced", message: "All files up to date", detail: null, error_kind: null, last_synced_at: ago(0, 19, 40), last_attempt_at: ago(0, 19, 40),
    pending_changes: 0, conflicts: [], pulled: 0, pushed: 1,
  } as T.SyncStatus,
};

function seed() {
  const topics: [string, [string, number, number][]][] = [
    ["Procurement", [["Purchase Requisition (ME51N)", 14, 46], ["Purchase Order (ME21N)", 11, 52], ["GR-IR Clearing", 0, 38], ["Pricing Procedure M-08", 1, 61], ["Release Strategy", 18, 44], ["Outline Agreements (ME31K)", 21, 29], ["Info Records (ME11)", 26, 33]]],
    ["Account Determination", [["OBYC Transaction Keys", 0, 72], ["Valuation Grouping Code", 3, 25], ["Account Modifiers", 5, 31]]],
    ["Invoice Verification", [["Logistics Invoice Verification (MIRO)", 2, 57], ["Tolerance Keys", 4, 22], ["GR-IR Maintenance (MR11)", 9, 19]]],
    ["Inventory Management", [["Movement Types", 6, 64], ["Split Valuation", 6, 41], ["Physical Inventory", 30, 27]]],
    ["Source Determination", [["Source List (ME01)", 12, 18], ["Quota Arrangement", 15, 23]]],
    ["Special Procurement", [["Subcontracting", 24, 48], ["Consignment", 28, 36], ["Stock Transport Orders", 33, 40]]],
  ];
  for (const [t, chs] of topics) {
    addDir(`03-study/${t}`);
    for (const [c, d, kb] of chs) put(`03-study/${t}/${c}/${c}.docx`, null, mockWordText(t, c), ago(d, 18 - (d % 6), 40 + (d % 19)), kb * 1024);
  }
  const notes: [string, string, string, string, string, number, string][] = [
    ["1234567", "MIRO: tolerance key PP blocks invoice for small price variance", "MM-IV-LIV", "MIRO, OMR6, MRBR", "UAT · client A", 1, "Explains how tolerance key PP (price variance) is evaluated per item in MIRO."],
    ["2345678", "OBYC: GBB-VBR account not found on goods issue 201", "MM-IM", "MIGO, OBYC, OMWB", "Rollout wave 2", 5, "Maintain GBB with modifier VBR in OBYC; verify with OMWB simulation."],
    ["3456789", "ME21N: release strategy not triggered after characteristic change", "MM-PUR", "ME21N, CL20N, CT04", "SAP Community thread", 11, "Characteristic value change does not re-trigger the release strategy."],
    ["4567890", "MR11: GR/IR clearing posts to wrong price difference account", "MM-IV-LIV", "MR11, OBYC", "Support ticket", 18, "MR11 posts differences via OBYC PRD for standard price materials."],
    ["5678901", "MIGO 541: subcontracting stock not visible in MB52", "MM-IM", "MIGO, ME2O, MB52", "Self study", 23, "Stock provided to vendor shows in ME2O, not MB52."],
  ];
  for (const [no, title, comp, tc, found, d, purpose] of notes) {
    put(`04-sap-notes/${no}.md`, { type: "sap-note", id: `n${no}`, note_no: Number(no), title, component: comp, version: "S/4HANA 2023", tcodes: tc.split(", "), found_in: found, found_on: ymd(addDays(now(), -d)), chapters: ["Tolerance Keys"], tags: [], created: ago(d), updated: ago(d) },
      `## Purpose\n${purpose}\n\n## Problem it solves\n\n## Solution / steps\n\n## My notes\n`, ago(d));
  }
  const links: [string, string, string, string][] = [
    ["https://help.sap.com/docs/obyc", "Automatic account determination (OBYC)", "help.sap.com", "Account Determination"],
    ["https://community.sap.com/split-valuation", "Split valuation step by step", "community-blog", "Inventory Management"],
    ["https://www.youtube.com/watch?v=release", "Release strategy with classification", "video", "Procurement"],
    ["https://help.sap.com/docs/liv-tolerance", "Tolerance limits in LIV", "help.sap.com", "Invoice Verification"],
    ["https://me.sap.com/notes/1234567", "Note search: MIRO payment block", "sap-for-me", "Invoice Verification"],
  ];
  links.forEach(([url, title, kind, topic], i) => put(`05-links/2026-12-0${i + 1}-${slug(title)}.md`, { type: "link", id: `l${i}`, url, title, kind, topic, why: "", tags: [], created: ago(i * 3), updated: ago(i * 3) }, "", ago(i * 3)));
  const jt = ["Finally clear on WRX vs BSX at GR. OBYC keys make sense now.", "Pricing schema M/08 condition types.", "Short day · read note on MR11.", "Split valuation and valuation types.", "Release strategy characteristics."];
  for (let i = 0; i < 40; i++) {
    if (i % 9 === 8) continue;
    const d = ymd(addDays(now(), -i));
    put(`06-journal/${d.slice(0, 4)}/${d}.md`, { type: "journal", id: `j${i}`, date: d, minutes: i === 0 ? 0 : [60, 120, 90, 30, 75, 45][i % 6], mood: 3 + (i % 3) - 1, studied: [], tags: [], created: ago(i), updated: ago(i) },
      `## What I studied\n${jt[i % jt.length]}\n\n## What clicked\n\n## What confused me\n\n## Tomorrow\n`, ago(i));
  }
  const t = ymd(now());
  const tasks: [string, string, string, string, string, string, number, number][] = [
    ["UAT support: MIRO tolerance errors", "work", "draft", "high", "Client A", t, 9, 2],
    ["Revise Split Valuation (OMWC)", "study", "draft", "med", "C_TS452", t, 13, 1.5],
    ["Config OMR6 tolerance keys", "work", "in-progress", "high", "Client A", ymd(addDays(now(), 1)), 10, 2],
    ["Write chapter: GR/IR Clearing", "study", "in-progress", "med", "Procurement", t, 18, 1.5],
    ["Release strategy CL20N change", "work", "review", "med", "Client B", ymd(addDays(now(), 2)), 11, 1],
    ["Mock quiz: Source Determination", "study", "review", "low", "Interview", ymd(addDays(now(), 3)), 20, 1],
    ["Migrate info records (LTMC)", "work", "done", "low", "Client B", ymd(addDays(now(), -2)), 9, 1],
  ];
  tasks.forEach(([title, section, status, priority, project, due, h, len], i) => {
    const start = new Date(`${due}T${String(h).padStart(2, "0")}:00:00`);
    put(`09-tasks/${section}/${due}-${slug(title)}.md`, { type: "task", id: `t${i}`, title, section, status, priority, due, start: iso(start), end: iso(new Date(start.getTime() + len * 3600000)), minutes_spent: i * 20, project, links: [], tags: [], created: ago(3), updated: ago(1) }, "", ago(1));
  });
  const qs: [string, string, string, number][] = [
    ["Walk me through how the system finds the G/L accounts for a GR against a PO item with account assignment K.", "Account Determination", "hard", 0],
    ["What is a valuation grouping code and where is it set?", "Account Determination", "medium", -1],
    ["Why is my invoice blocked for payment after MIRO?", "Invoice Verification", "medium", 0],
    ["Explain the source determination sequence in a PR.", "Source Determination", "hard", 2],
    ["How does subcontracting work end to end (541, 101, 543)?", "Special Procurement", "medium", -3],
  ];
  qs.forEach(([q, topic, diff, due], i) => put(`07-interview/questions/${slug(topic)}/${slug(q).slice(0, 40)}.md`, { type: "question", id: `q${i}`, question: q, topic, difficulty: diff, asked_at: "", next_review: ymd(addDays(now(), due)), interval_days: 3, ease: 2.5, links: [], tags: [], created: ago(9), updated: ago(2) },
    "## Model answer\nFor an account-assigned item the GR does not hit stock. Debit goes to the consumption account (KBS), credit to GR/IR via WRX. OBYC resolves WRX by chart of accounts and valuation grouping code.\n\n## Common follow-ups\n- What changes with a stock item (BSX)?\n- How would you debug with OMWB?\n", ago(2)));
  put("07-interview/_schedule.md", { type: "quiz-schedule", timezone: "Asia/Kolkata", sessions: [{ days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], time: "20:00", questions: 8, mode: "review" }, { days: ["sat"], time: "10:00", questions: 10, mode: "mock-interview" }] }, "");
  put("02-exams/c-ts452/exam.md", { type: "exam", id: "e1", code: "C_TS452", name: "SAP Certified Associate - SAP S/4HANA Sourcing and Procurement", exam_date: ymd(addDays(now(), 41)), passing_score: 76, status: "preparing", attempts: [], tags: [], created: ago(20), updated: ago(2) }, "");
  const areas: [string, string, string, string][] = [
    ["01-source-to-pay", "Source to Pay Process", "21-30", "- [x] Create and process PRs and POs (ME51N, ME21N)  #confidence/5  [[Purchase Order (ME21N)]]\n- [x] Goods receipt and reversal (MIGO, mvt 101/102)  #confidence/4\n- [x] Logistics invoice verification (MIRO)  #confidence/3\n    - [x] Tolerance keys and blocking reasons  #confidence/3\n    - [ ] GR/IR clearing (MR11)  #confidence/2\n- [ ] Release strategy for POs  #confidence/2  [[Release Strategy]]\n"],
    ["02-special-procurement", "Special Procurement Process", "11-20", "- [x] Subcontracting process  #confidence/4  [[Subcontracting]]\n- [ ] Consignment and pipeline  #confidence/3\n- [ ] Stock transport orders  #confidence/2\n"],
    ["03-master-data", "Master Data", "11-20", "- [x] Material master views  #confidence/4\n- [x] Business partner for suppliers  #confidence/4\n- [ ] Purchasing info records  #confidence/3\n"],
    ["04-source-determination", "Source Determination", "11-20", "- [x] Maintain source list (ME01) and explain fixed / blocked sources  #confidence/4  [[Source List (ME01)]]\n- [x] Configure and use quota arrangements (MEQ1)  #confidence/3  [[Quota Arrangement]]\n- [ ] Explain source determination sequence in PR/PO  #confidence/2\n- [ ] Regular vendor and source determination in MRP  #confidence/1\n"],
    ["05-configuration", "Configuration", "11-20", "- [x] Configure automatic account determination  #confidence/4  [[OBYC Transaction Keys]]\n- [ ] Account modifier for GBB  #confidence/2\n- [x] Configure tolerance limits for LIV  #confidence/4\n- [ ] Define number ranges for PO  #confidence/3\n"],
    ["06-contract-management", "Contract Management", "<=10", "- [ ] Contracts and release orders  #confidence/2\n- [ ] Scheduling agreements  #confidence/2\n"],
    ["07-inventory-management", "Inventory Management", "<=10", "- [x] Movement types  #confidence/5\n- [x] Physical inventory  #confidence/4\n"],
    ["08-mrp", "Materials Requirement Planning", "<=10", "- [ ] Consumption-based planning  #confidence/1\n- [ ] Reorder point planning  #confidence/2\n"],
  ];
  areas.forEach(([s, area, w, body], i) => put(`02-exams/c-ts452/syllabus/${s}.md`, { type: "syllabus", id: `s${i}`, exam: "C_TS452", area, weight_pct: w, order: i + 1, tags: [], created: ago(20), updated: ago(i) }, body));
  put("01-goals/pass-c-ts452.md", { type: "goal", id: "g1", title: "Pass C_TS452 first attempt", status: "active", target_date: ymd(addDays(now(), 41)), exams: ["C_TS452"], topics: [], tags: [], created: ago(30), updated: ago(3) }, "## Why it matters\nCertified S/4HANA procurement for the next rollout.\n");
  put("01-goals/write-all-chapters.md", { type: "goal", id: "g2", title: "Write every chapter in my own words", status: "active", target_date: ymd(addDays(now(), 15)), exams: [], topics: ["Procurement"], tags: [], created: ago(30), updated: ago(3) }, "## Why it matters\n");
  const books: [string, string, string, string][] = [
    ["sap-mm/configuration", "Configuring SAP MM", "done", "#6b4fbb"],
    ["sap-mm/configuration", "Materials Management with SAP S/4HANA", "reading", "#0f8b8d"],
    ["sap-mm/integration-fi-mm", "Integration of FI and MM", "to-read", "#d9622b"],
    ["s-4hana-sourcing", "S/4HANA Sourcing and Procurement", "reading", "#2e8540"],
    ["certification-guides", "C_TS452 certification guide", "to-read", "#c2185b"],
  ];
  books.forEach(([cat, title, status], i) => put(`08-books/${cat}/${slug(title)}.md`, { type: "book", id: `b${i}`, title, author: "", edition: "", sap_release: "S/4HANA 2023", category: cat, status, file: "https://drive.google.com/", size_mb: 12 + i * 9, tags: [], created: ago(40), updated: ago(i) }, "## Why I'm reading it\n\n## Chapter notes\n"));
  addDir("08-books/soft-skills");
}
seed();

// ------------------------------------------------------------------ commands

function status(): T.AppStatus {
  return {
    setup_complete: state.setup, unlocked: state.unlocked,
    lock: { pin_set: true, token_set: true, failed_attempts: state.fails, cooldown_s: 0 },
    data_dir: "D:\\SAP-Learning-Hub", repo: "shiva/sap-learning-hub", default_data_dir: "D:\\SAP-Learning-Hub",
  };
}

function listDir(path: string): T.Entry[] {
  const pre = path ? `${path}/` : "";
  const out: T.Entry[] = [];
  for (const d of dirs) if (d.startsWith(pre) && d.length > pre.length && !d.slice(pre.length).includes("/")) out.push({ path: d, name: d.slice(pre.length), is_dir: true, size: 0, modified: null });
  for (const [p, f] of files) if (p.startsWith(pre) && !p.slice(pre.length).includes("/")) out.push({ path: p, name: p.slice(pre.length), is_dir: false, size: f.size, modified: f.modified });
  return out.sort((a, b) => Number(b.is_dir) - Number(a.is_dir) || a.name.localeCompare(b.name));
}

function chapters(topicDir: string): T.ChapterSummary[] {
  return listDir(topicDir).filter((e) => e.is_dir).flatMap((d) => {
    const f = listDir(d.path).find((x) => x.name.endsWith(".docx"));
    return f ? [{ title: d.name, topic: topicDir.split("/")[1], dir: d.path, path: f.path, size: f.size, modified: f.modified }] : [];
  });
}

function topics(): T.TopicSummary[] {
  return listDir("03-study").filter((e) => e.is_dir).map((e) => {
    const cs = chapters(e.path);
    return { name: e.name, dir: e.path, chapter_count: cs.length, modified: cs.map((c) => c.modified ?? "").sort().pop() ?? null };
  });
}

function touch(paths: string[]) {
  emit("hub://fs", { changed: paths, external: [] });
  state.sync = { ...state.sync, state: "waiting", pending_changes: state.sync.pending_changes + 1, message: "Changes waiting" };
  emit("hub://sync", { kind: "status", ...state.sync });
  setTimeout(() => {
    state.sync = { ...state.sync, state: "synced", pending_changes: 0, last_synced_at: iso(), last_attempt_at: iso(), message: "All files up to date" };
    emit("hub://sync", { kind: "status", ...state.sync });
  }, 1800);
}

function rename(from: string, to: string) {
  for (const p of [...files.keys()]) if (p === from || p.startsWith(`${from}/`)) { files.set(to + p.slice(from.length), files.get(p)!); files.delete(p); }
  for (const d of [...dirs]) if (d === from || d.startsWith(`${from}/`)) { dirs.delete(d); addDir(to + d.slice(from.length)); }
}

// Sample text of a Word chapter, as the Rust extractor returns it: heading
// paragraphs start with \u001e and Word's saved page breaks are \f.
function mockWordText(topic: string, c: string) {
  const H = "\u001e";
  return [
    `${H}${c}`,
    `Notes on ${c} in S/4HANA Sourcing and Procurement (${topic}). Written from project experience.`,
    `${H}Configuration`,
    `SPRO path and the key settings. Check OBYC transaction keys BSX, WRX and GBB where the posting hits stock or the GR/IR clearing account.`,
    `\f${H}Key transactions`,
    `ME21N to create the purchase order, MIGO for the goods receipt, MIRO for the invoice and MR11 to clear old GR/IR balances.`,
    `${H}Common issues`,
    `Price variance blocks in MIRO (tolerance key PP), GR/IR differences after partial deliveries, and the WRX posting going to the wrong account.`,
    "",
  ].join("\n");
}

function mockMatches(body: string, words: string[]): T.SearchMatch[] {
  const lines = body.split("\n");
  const out: T.SearchMatch[] = [];
  let section: string | null = null;
  let page = 1;
  const paged = body.includes("\f");
  for (const raw of lines) {
    page += (raw.match(/\f/g) ?? []).length;
    const line = raw.replace(/\f/g, "");
    // eslint-disable-next-line no-control-regex
    if (line.startsWith("\u001e") || line.startsWith("#")) { section = line.replace(/^[\u001e#\s]+/, ""); }
    const low = line.toLowerCase();
    if (!words.length || !words.some((w) => low.includes(w))) continue;
    // eslint-disable-next-line no-control-regex
    const text = line.replace(/^[\u001e#\s]+/, "");
    const highlights: [number, number][] = [];
    for (const w of words) {
      let i = text.toLowerCase().indexOf(w);
      while (i >= 0) { highlights.push([i, i + w.length]); i = text.toLowerCase().indexOf(w, i + w.length); }
    }
    highlights.sort((a, b) => a[0] - b[0]);
    out.push({ section, page: paged ? page : null, snippet: text.slice(0, 160), highlights });
  }
  return out.slice(0, 8);
}

function search(query: string, filters: T.SearchFilters, offset: number, limit: number): T.SearchResult {
  const t0 = performance.now();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const facets: T.SearchFacets = { kind: {}, topic: {}, chapter: {}, tag: {}, component: {}, tcode: {}, month: {} };
  const hits: T.SearchHit[] = [];
  for (const [path, f] of files) {
    if (path.startsWith("_") || path.includes("/_")) continue;
    const fm = f.fm ?? {};
    const kind = path.endsWith(".docx") ? "chapter" : fm.type === "sap-note" ? "note" : String(fm.type ?? "doc");
    if (["quiz-schedule"].includes(kind)) continue;
    const title = path.endsWith(".docx") ? path.split("/").pop()!.replace(".docx", "") : fm.type === "sap-note" ? `${fm.note_no} · ${fm.title}` : String(fm.title ?? fm.question ?? fm.area ?? fm.date ?? path);
    const text = `${title} ${Object.values(fm).join(" ")} ${f.body} ${path}`.toLowerCase();
    if (words.length && !words.every((w) => text.includes(w))) continue;
    const topic = path.startsWith("03-study/") ? path.split("/")[1] : String(fm.topic ?? "");
    const comp = String(fm.component ?? "");
    const tcodes = Array.isArray(fm.tcodes) ? (fm.tcodes as string[]) : [];
    const month = (String(fm.updated ?? f.modified)).slice(0, 7);
    if (filters.topic && topic !== filters.topic) continue;
    if (filters.component && !comp.startsWith(filters.component)) continue;
    if (filters.tcode && !tcodes.map((x) => x.toUpperCase()).includes(filters.tcode.toUpperCase())) continue;
    if (filters.from && f.modified.slice(0, 10) < filters.from) continue;
    if (filters.exclude_kinds?.includes(kind)) continue;
    facets.kind[kind] = (facets.kind[kind] ?? 0) + 1;
    if (filters.kinds?.length && !filters.kinds.includes(kind)) continue;
    if (topic) facets.topic[topic] = (facets.topic[topic] ?? 0) + 1;
    if (comp) facets.component[comp] = (facets.component[comp] ?? 0) + 1;
    tcodes.forEach((c) => (facets.tcode[c] = (facets.tcode[c] ?? 0) + 1));
    facets.month[month] = (facets.month[month] ?? 0) + 1;
    const matches = path.endsWith(".docx") || f.body ? mockMatches(f.body, words) : [];
    // eslint-disable-next-line no-control-regex
    const body = (f.body || `${title}. ${String(fm.title ?? "")}`).replace(/[\u001e\f#*\-[\]]/g, " ").replace(/\s+/g, " ").trim();
    const at = words.length ? Math.max(0, body.toLowerCase().indexOf(words[0]) - 40) : 0;
    const snippet = body.slice(at, at + 160) || title;
    const highlights: [number, number][] = [];
    for (const w of words) {
      let i = snippet.toLowerCase().indexOf(w);
      while (i >= 0) { highlights.push([i, i + w.length]); i = snippet.toLowerCase().indexOf(w, i + w.length); }
    }
    const crumb = path.startsWith("03-study/") ? ["Study", topic] : [{ note: "SAP Notes", question: "Interview", journal: "Journal", task: "Tasks", link: "Links", book: "Books", syllabus: "Syllabus", goal: "Goals", exam: "Exams" }[kind] ?? "Files", topic || comp].filter(Boolean);
    const score = words.reduce((a, w) => a + (title.toLowerCase().includes(w) ? 3 : 1), 0) + (kind === "chapter" ? 2 : 0);
    const first = matches[0];
    hits.push(first ? { path, kind, title, breadcrumb: crumb, snippet: first.snippet, highlights: first.highlights, section: first.section, page: first.page, matches, score } : { path, kind, title, breadcrumb: crumb, snippet, highlights, matches, score });
  }
  hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return { total: hits.length, hits: hits.slice(offset, offset + limit), facets, took_ms: Math.max(1, Math.round(performance.now() - t0)) };
}

type Args = Record<string, unknown>;
const S = (a: Args | undefined, k: string) => String(a?.[k] ?? "");

async function handle(cmd: string, a?: Args): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 15));
  switch (cmd) {
    case "app_status": return status();
    case "profile_photo": return state.photo ?? null;
    case "profile_photo_set": state.photo = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1ba1e2"/><stop offset="1" stop-color="#7b2fd0"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><circle cx="50" cy="40" r="18" fill="#fff" opacity=".9"/><ellipse cx="50" cy="92" rx="32" ry="26" fill="#fff" opacity=".9"/></svg>'); return state.photo;
    case "profile_photo_remove": state.photo = null; return null;
    case "storage_get": case "storage_set": return { path: "G:\\My Drive", detected: !a?.path, google_drive: "G:\\My Drive" };
    case "lock_screen": return { display_name: String(state.settings.profile.display_name), clock_24h: true, auto_lock_minutes: 15, wallpaper_interval_s: 8, wallpaper_count: 0 };
    case "lock_screen_wallpaper": return null;
    case "unlock":
      if (S(a, "pin") !== state.pin && S(a, "pin").length < 4) { state.fails++; throw err("incorrect_pin", "Incorrect PIN"); }
      if (S(a, "pin") === "0000") { state.fails++; throw err("incorrect_pin", "Incorrect PIN"); }
      state.unlocked = true; state.fails = 0; return status();
    case "lock": state.unlocked = false; return null;
    case "setup_first_run": state.setup = true; state.unlocked = true; return status();
    case "check_github": return { full_name: S(a, "repo"), private: true, default_branch: "main", can_push: true };
    case "change_pin": if (S(a, "oldPin") !== state.pin) throw err("incorrect_pin", "Incorrect PIN"); state.pin = S(a, "newPin"); return null;
    case "reset_pin": state.pin = S(a, "newPin"); state.unlocked = true; return status();
    case "replace_token": return null;
    case "read_file": return doc(S(a, "path"));
    case "save_body": { const p = S(a, "path"); const f = files.get(p); if (!f) throw err("not_found", "gone"); f.body = S(a, "body"); f.hash = seq++; f.modified = iso(); touch([p]); return { path: p, hash: String(f.hash), conflict_copy: null, warning: null }; }
    case "write_file": { const p = S(a, "path"); put(p, files.get(p)?.fm ?? null, S(a, "raw")); touch([p]); return { path: p, hash: String(files.get(p)!.hash), conflict_copy: null, warning: null }; }
    case "set_fields": { const p = S(a, "path"); const f = files.get(p); if (!f) throw err("not_found", "gone"); f.fm = { ...(f.fm ?? {}), ...(a?.fields as T.Frontmatter) }; f.hash = seq++; f.modified = iso(); touch([p]); return { path: p, hash: String(f.hash), conflict_copy: null, warning: null }; }
    case "list_dir": return listDir(S(a, "path"));
    case "delete_path": {
      const p = S(a, "path"); const tp = `_trash/${Date.now()}/${p.split("/").pop()}`;
      const moved = [...files.entries()].filter(([k]) => k === p || k.startsWith(`${p}/`));
      moved.forEach(([k]) => files.delete(k));
      [...dirs].filter((d) => d === p || d.startsWith(`${p}/`)).forEach((d) => dirs.delete(d));
      trash.set(tp, { original: p, file: moved.map((m) => m[1]), paths: moved.map((m) => m[0]), at: iso() });
      touch([p]); return tp;
    }
    case "list_trash": return [...trash.entries()].map(([k, v]) => ({ trash_path: k, original_path: v.original, deleted_at: v.at }));
    case "restore_trash": { const t = trash.get(S(a, "trashPath")); if (!t) throw err("not_found", "gone"); t.paths.forEach((p, i) => { addDir(p.split("/").slice(0, -1).join("/")); files.set(p, t.file[i]); }); trash.delete(S(a, "trashPath")); touch([t.original]); return t.original; }
    case "open_external": case "reveal_in_explorer": case "open_url": console.info(`[preview] ${cmd}`, a); return null;
    case "study_list_topics": return topics();
    case "study_list_chapters": return chapters(S(a, "topicDir"));
    case "study_create_topic": { const n = S(a, "name").trim(); if (dirs.has(`03-study/${n}`)) throw err("already_exists", `Topic "${n}" already exists`); addDir(`03-study/${n}`); touch([`03-study/${n}`]); return { name: n, dir: `03-study/${n}`, chapter_count: 0, modified: null }; }
    case "study_create_chapter": {
      const t = S(a, "topic").trim(); const c = S(a, "title").replace(/[<>:"/\\|?*]/g, "").trim();
      const dir = `03-study/${t}/${c}`;
      if (dirs.has(dir)) throw err("already_exists", `Chapter "${c}" already exists in ${t}`);
      put(`${dir}/${c}.docx`, null, "", iso(), 12000); touch([dir]);
      return { path: `${dir}/${c}.docx`, dir, body_offset: 0 };
    }
    case "study_import_chapter": {
      const t = S(a, "topic").trim(); const c = S(a, "title").replace(/[<>:"/\\|?*]/g, "").trim();
      if (!S(a, "sourcePath").toLowerCase().endsWith(".docx")) throw err("invalid", "Pick a Word document (.docx)");
      const dir = `03-study/${t}/${c}`;
      if (dirs.has(dir)) throw err("already_exists", `Chapter "${c}" already exists in ${t}`);
      put(`${dir}/${c}.docx`, null, "", iso(), 48000); touch([dir]);
      return { path: `${dir}/${c}.docx`, dir, body_offset: 0 };
    }
    case "study_rename_chapter": { const d = S(a, "chapterDir"); const n = S(a, "newTitle"); const nd = `${d.split("/").slice(0, -1).join("/")}/${n}`; const old = d.split("/").pop()!; rename(d, nd); const f = files.get(`${nd}/${old}.docx`); if (f) { files.delete(`${nd}/${old}.docx`); files.set(`${nd}/${n}.docx`, f); } touch([nd]); return chapters(nd.split("/").slice(0, 2).join("/")).find((x) => x.dir === nd); }
    case "study_rename_topic": { const d = S(a, "topicDir"); const nd = `03-study/${S(a, "newName")}`; rename(d, nd); touch([nd]); return topics().find((x) => x.dir === nd); }
    case "create_record": return createRecord(S(a, "kind"), (a?.args ?? {}) as Args);
    case "find_sap_note": { const p = `04-sap-notes/${S(a, "noteNo")}.md`; return files.has(p) ? { path: p, title: String(files.get(p)!.fm?.title ?? "") } : null; }
    case "find_link": return [...files.entries()].filter(([p, f]) => p.startsWith("05-links/") && f.fm?.url === S(a, "url")).map(([p, f]) => ({ path: p, title: String(f.fm?.title ?? "") }));
    case "settings_get": return state.settings[S(a, "section")] ?? {};
    case "settings_update": { const s = S(a, "section"); state.settings[s] = { ...state.settings[s], ...(a?.patch as T.Frontmatter) }; return state.settings[s]; }
    case "wallpaper_add": case "wallpaper_remove": case "wallpaper_reorder": return [];
    case "sync_status": return { status: state.sync, running: false, history: [
      { at: ago(0, 19, 40), result: "synced", trigger: "auto", pulled: 0, pushed: 1, duration_ms: 1200, error: null },
      { at: ago(0, 19, 38), result: "synced", trigger: "pull", pulled: 2, pushed: 0, duration_ms: 900, error: null },
      { at: ago(0, 17, 20), result: "failed", trigger: "auto", pulled: 0, pushed: 0, duration_ms: 300, error: "No internet connection" },
    ] };
    case "sync_now": state.sync = { ...state.sync, state: "syncing", message: "Syncing…" }; emit("hub://sync", { kind: "status", ...state.sync }); setTimeout(() => { state.sync = { ...state.sync, state: "synced", last_synced_at: iso(), message: "All files up to date" }; emit("hub://sync", { kind: "status", ...state.sync }); }, 1500); return null;
    case "conflicts_list": return [];
    case "conflict_resolve": return "";
    case "search": return search(S(a, "query"), (a?.filters ?? {}) as T.SearchFilters, Number(a?.offset ?? 0), Number(a?.limit ?? 50));
    case "search_rebuild": return files.size;
    default: throw err("invalid", `Preview has no command ${cmd}`);
  }
}

function createRecord(kind: string, a: Args): T.Created {
  const t = ymd(now());
  const mk = (path: string, fm: T.Frontmatter, body = "") => {
    if (files.has(path)) throw err("already_exists", `${path} exists`);
    put(path, { id: `x${seq}`, ...fm, created: iso(), updated: iso() }, body);
    touch([path]);
    return { path, dir: path.split("/").slice(0, -1).join("/"), body_offset: 0 };
  };
  switch (kind) {
    case "sap_note": { const no = S(a, "note_no").replace(/^0+/, ""); if (!/^\d+$/.test(no)) throw err("invalid", "An SAP Note number is digits only, e.g. 1234567"); if (files.has(`04-sap-notes/${no}.md`)) throw err("already_exists", `SAP Note ${no} is already in your collection`); return mk(`04-sap-notes/${no}.md`, { type: "sap-note", note_no: Number(no), title: S(a, "title"), component: "", version: "", tcodes: [], found_in: "", found_on: t, chapters: [], tags: [] }, "## Purpose\n\n## Problem it solves\n\n## Solution / steps\n\n## My notes\n"); }
    case "link": return mk(`05-links/${t}-${slug(S(a, "title") || S(a, "url"))}.md`, { type: "link", url: S(a, "url"), title: S(a, "title") || S(a, "url"), kind: S(a, "url").includes("help.sap.com") ? "help.sap.com" : "other", topic: "", why: "", tags: [] });
    case "journal_day": case "journal_today": { const t = kind === "journal_day" ? S(a, "date") : ymd(now()); if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) throw err("invalid", "Pick a date like 2026-12-19"); const p = `06-journal/${t.slice(0, 4)}/${t}.md`; if (files.has(p)) return { path: p, dir: p.split("/").slice(0, -1).join("/"), body_offset: 0 }; return mk(p, { type: "journal", date: t, minutes: 0, mood: 3, studied: [], tags: [] }, "## What I studied\n\n## What clicked\n\n## What confused me\n\n## Tomorrow\n"); }
    case "task": return mk(`09-tasks/${S(a, "section")}/${t}-${slug(S(a, "title"))}-${seq}.md`, { type: "task", title: S(a, "title"), section: S(a, "section"), status: "draft", priority: "med", due: null, start: null, end: null, minutes_spent: 0, project: "", links: [], tags: [] });
    case "question": return mk(`07-interview/questions/${slug(S(a, "topic") || "general")}/${slug(S(a, "question")).slice(0, 40)}.md`, { type: "question", question: S(a, "question"), topic: S(a, "topic"), difficulty: "medium", asked_at: "", next_review: t, interval_days: 0, ease: 2.5, links: [], tags: [] }, "## Model answer\n\n## Common follow-ups\n");
    case "goal": return mk(`01-goals/${slug(S(a, "title"))}.md`, { type: "goal", title: S(a, "title"), status: "active", target_date: null, exams: [], topics: [], tags: [] }, "## Why it matters\n");
    case "exam": return mk(`02-exams/${slug(S(a, "code"))}/exam.md`, { type: "exam", code: S(a, "code"), name: S(a, "name"), exam_date: null, passing_score: Number(a.passing_score ?? 76), status: "preparing", attempts: [], tags: [] });
    case "syllabus_area": { const d = S(a, "exam_dir"); if (!files.has(`${d}/exam.md`)) throw err("invalid", "Pick the exam this syllabus belongs to"); const order = Number(a.order ?? 1); let p = `${d}/syllabus/${String(order).padStart(2, "0")}-${slug(S(a, "area"))}.md`; let n = 2; while (files.has(p)) p = p.replace(/(-\d+)?\.md$/, `-${n++}.md`); return mk(p, { type: "syllabus", exam: S(a, "exam"), area: S(a, "area"), weight_pct: S(a, "weight_pct"), order, tags: [] }, "- [ ] \n"); }
    case "book": { const cat = S(a, "category").split("/").filter(Boolean).map(slug).join("/"); return mk(`08-books/${cat ? `${cat}/` : ""}${slug(S(a, "title"))}.md`, { type: "book", title: S(a, "title"), author: "", edition: "", sap_release: "", category: cat, status: "to-read", file: "", size_mb: null, tags: [] }, "## Why I'm reading it\n\n## Chapter notes\n"); }
    case "book_category": { const cat = `08-books/${S(a, "category").split("/").filter(Boolean).map(slug).join("/")}`; addDir(cat); touch([cat]); return { path: cat, dir: cat, body_offset: 0 }; }
    default: throw err("invalid", `Unknown record kind ${kind}`);
  }
}

export const mockInvoke = <R,>(cmd: string, args?: Record<string, unknown>) => handle(cmd, args) as Promise<R>;
export const mockListen = <P,>(event: string, cb: (e: { payload: P }) => void) => {
  const set = listeners.get(event) ?? new Set();
  set.add(cb as (e: { payload: unknown }) => void);
  listeners.set(event, set);
  return Promise.resolve(() => set.delete(cb as (e: { payload: unknown }) => void));
};
/** Preview helpers (snapshots): start unlocked, pick theme/layout. */
export function previewSetup(opts: { unlocked?: boolean; theme?: string; layout?: string; accent?: string }) {
  if (opts.unlocked) state.unlocked = true;
  if (opts.theme) state.settings.appearance.theme = opts.theme;
  if (opts.layout) state.settings.appearance.home_layout = opts.layout;
  if (opts.accent) state.settings.appearance.accent = opts.accent;
}
