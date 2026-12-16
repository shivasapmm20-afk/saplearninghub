// Progress maths for the syllabus, exams, journal and dashboard (spec 9.3, 9.4, 9.7, 11).
// Everything is computed from files; nothing is stored as an aggregate.
import { addDays, daysBetween, parseYmd, startOfWeek, ymd } from "./dates";

/** "21-30" -> 25.5 · "<=10" / "≤10" -> 5 · "15" -> 15 · junk -> 0. */
export function weightMidpoint(w: unknown): number {
  const s = String(w ?? "").replace(/%/g, "").trim();
  const range = /^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)$/.exec(s);
  if (range) return (Number(range[1]) + Number(range[2])) / 2;
  const upto = /^(?:<=|≤|<)\s*(\d+(?:\.\d+)?)$/.exec(s);
  if (upto) return Number(upto[1]) / 2;
  const n = Number(s);
  return Number.isFinite(n) && s !== "" ? n : 0;
}

export function weightLabel(w: unknown): string {
  const s = String(w ?? "").trim();
  if (!s) return "";
  return `${s.replace(/^<=/, "≤")}%`.replace(/%%$/, "%");
}

export interface AreaProgress {
  weight: unknown;
  done: number;
  total: number;
}

export function completion(a: { done: number; total: number }): number {
  return a.total > 0 ? a.done / a.total : 0;
}

/** Readiness = Σ(weight midpoint × area completion) / Σ weight midpoints, 0..1. */
export function readiness(areas: AreaProgress[]): number {
  let num = 0;
  let den = 0;
  for (const a of areas) {
    const w = weightMidpoint(a.weight);
    num += w * completion(a);
    den += w;
  }
  return den > 0 ? num / den : 0;
}

export function pct(x: number): number {
  return Math.round(x * 100);
}

export interface DayEntry {
  date: string; // YYYY-MM-DD
  minutes: number;
}

/**
 * Streak = consecutive days with an entry and minutes > 0, ending today
 * (or yesterday, when today's entry is not written yet).
 */
export function streak(entries: DayEntry[], today = new Date()): number {
  const studied = new Set(entries.filter((e) => e.minutes > 0).map((e) => e.date));
  let d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!studied.has(ymd(d))) d = addDays(d, -1);
  let n = 0;
  while (studied.has(ymd(d))) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

export function bestStreak(entries: DayEntry[]): number {
  const days = [...new Set(entries.filter((e) => e.minutes > 0).map((e) => e.date))].sort();
  let best = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const s of days) {
    const d = parseYmd(s);
    run = prev && daysBetween(prev, d) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

/** Minutes per day Monday..Sunday of the week containing `today`. */
export function weekMinutes(entries: DayEntry[], today = new Date()): number[] {
  const mon = startOfWeek(today);
  const out = [0, 0, 0, 0, 0, 0, 0];
  for (const e of entries) {
    const i = daysBetween(mon, parseYmd(e.date));
    if (i >= 0 && i < 7) out[i] += e.minutes;
  }
  return out;
}

/** Minutes per calendar month for the last `n` months (oldest first). */
export function monthMinutes(entries: DayEntry[], n = 6, today = new Date()): { label: string; minutes: number }[] {
  const out: { key: string; label: string; minutes: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    out.push({ key: ymd(d).slice(0, 7), label: d.toLocaleDateString("en-GB", { month: "short" }), minutes: 0 });
  }
  for (const e of entries) {
    const m = out.find((o) => o.key === e.date.slice(0, 7));
    if (m) m.minutes += e.minutes;
  }
  return out.map(({ label, minutes }) => ({ label, minutes }));
}

export function hours(minutes: number): string {
  const h = minutes / 60;
  return `${h >= 10 ? Math.round(h) : Math.round(h * 10) / 10} h`;
}

/** Days until an exam date (negative once it has passed), or null if unset. */
export function daysTo(date: string, today = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  return daysBetween(today, parseYmd(date));
}

/** Average self-grade (1..4) per topic over the last `days` days, lowest first. */
export function weakestTopics(
  grades: { topic: string; score: number; date: string }[],
  days = 30,
  today = new Date(),
): { topic: string; avg: number; n: number }[] {
  const since = ymd(addDays(today, -days));
  const by = new Map<string, { sum: number; n: number }>();
  for (const g of grades) {
    if (g.date < since || !g.topic) continue;
    const b = by.get(g.topic) ?? { sum: 0, n: 0 };
    b.sum += g.score;
    b.n++;
    by.set(g.topic, b);
  }
  return [...by.entries()].map(([topic, b]) => ({ topic, avg: b.sum / b.n, n: b.n })).sort((a, b) => a.avg - b.avg);
}
