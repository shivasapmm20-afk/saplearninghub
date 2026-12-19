// Figures for live tiles, the dashboard and module headers, computed from the
// loaded files on every change (spec 11: no stored aggregates).
import { useMemo } from "react";
import { useHub, type HubData, type Settings } from "../store/hub";
import { day, num, str } from "../lib/fm";
import { leaves, parseObjectives } from "../lib/md";
import { completion, daysTo, readiness, streak, weekMinutes, type DayEntry } from "../lib/progress";
import { isDue } from "../lib/srs";
import { addDays, DOW, ymd } from "../lib/dates";
import type { Rec } from "../lib/records";

export function areaProgress(r: Rec) {
  const objs = parseObjectives(r.body);
  const ls = leaves(objs);
  const done = ls.filter((o) => o.done).length;
  const rated = ls.filter((o) => o.confidence > 0);
  return {
    objectives: objs,
    done,
    total: ls.length,
    pct: Math.round(completion({ done, total: ls.length }) * 100),
    confidence: rated.length ? rated.reduce((a, o) => a + o.confidence, 0) / rated.length : 0,
  };
}

export function examCode(r: Rec): string {
  return str(r.fm, "code") || str(r.fm, "exam");
}

export function journalEntries(journal: Rec[]): DayEntry[] {
  return journal.map((j) => ({ date: day(j.fm, "date") || j.path.split("/").pop()!.slice(0, 10), minutes: num(j.fm, "minutes") }));
}

export interface QuizSession {
  days: string[];
  time: string;
  questions: number;
  topics: string[];
  mode: string;
}

export function quizSessions(schedule: Rec | null): QuizSession[] {
  const raw = schedule?.fm.sessions;
  if (!Array.isArray(raw)) return [];
  return raw.map((s) => {
    const o = (s ?? {}) as Record<string, unknown>;
    const days = Array.isArray(o.days) ? o.days.map((d) => String(d).toLowerCase().slice(0, 3)) : ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
    return {
      days,
      time: String(o.time ?? "20:00"),
      questions: Number(o.questions ?? 10),
      topics: Array.isArray(o.topics) ? o.topics.map(String) : [],
      mode: String(o.mode ?? "review"),
    };
  });
}

/** Next scheduled quiz from now (within a week). */
export function nextQuiz(sessions: QuizSession[], now = new Date()): { at: Date; session: QuizSession } | null {
  let best: { at: Date; session: QuizSession } | null = null;
  for (let i = 0; i < 8; i++) {
    const d = addDays(now, i);
    for (const s of sessions) {
      if (!s.days.includes(DOW[d.getDay()])) continue;
      const [h, m] = s.time.split(":").map(Number);
      const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h || 0, m || 0);
      if (at <= now) continue;
      if (!best || at < best.at) best = { at, session: s };
    }
    if (best) break;
  }
  return best;
}

export function taskDue(t: Rec): string {
  return day(t.fm, "due") || day(t.fm, "start");
}

export function computeStats(data: HubData, settings: Settings, now = new Date()) {
  const today = ymd(now);
  const weekAgo = ymd(addDays(now, -7));

  // study
  const chapters = [...data.chapters].sort((a, b) => (b.modified ?? "").localeCompare(a.modified ?? ""));
  const editedToday = chapters.filter((c) => (c.modified ?? "").slice(0, 10) === today).length;

  // exam
  const target = str(settings.profile, "target_exam") || examCode(data.exams[0] ?? ({ fm: {} } as Rec));
  const exam = data.exams.find((e) => examCode(e).toLowerCase() === target.toLowerCase()) ?? data.exams[0] ?? null;
  const code = exam ? examCode(exam) : target;
  const areas = data.syllabus.filter((a) => !code || str(a.fm, "exam").toLowerCase() === code.toLowerCase());
  const prog = areas.map((a) => ({ rec: a, ...areaProgress(a) }));
  const done = prog.reduce((a, p) => a + p.done, 0);
  const total = prog.reduce((a, p) => a + p.total, 0);
  const ready = readiness(prog.map((p) => ({ weight: p.rec.fm.weight_pct, done: p.done, total: p.total })));
  const examDate = (exam && day(exam.fm, "exam_date")) || day(settings.profile, "exam_date");
  const daysLeft = daysTo(examDate, now);
  const passing = exam ? num(exam.fm, "passing_score", 76) : 76;

  // notes, links, books, goals
  const notes = [...data.notes].sort((a, b) => (day(b.fm, "found_on") || str(b.fm, "created")).localeCompare(day(a.fm, "found_on") || str(a.fm, "created")));
  const notesWeek = data.notes.filter((n) => (day(n.fm, "found_on") || str(n.fm, "created").slice(0, 10)) >= weekAgo).length;
  const links = [...data.links].sort((a, b) => str(b.fm, "created").localeCompare(str(a.fm, "created")));
  const reading = data.books.filter((b) => str(b.fm, "status") === "reading");
  const activeGoals = data.goals.filter((g) => str(g.fm, "status", "active") === "active");

  // tasks
  const open = data.tasks.filter((t) => str(t.fm, "status") !== "done");
  const dueToday = open.filter((t) => {
    const d = taskDue(t);
    return d !== "" && d <= today;
  });
  const dueWork = dueToday.filter((t) => str(t.fm, "section") === "work").length;

  // journal
  const entries = journalEntries(data.journal);
  // a day counts for the streak when it has minutes or at least one topic logged
  const st = streak(data.journal.map((j, i) => ({ ...entries[i], minutes: Math.max(entries[i].minutes, Array.isArray(j.fm.studied) && j.fm.studied.length ? 1 : 0) })), now);
  const week = weekMinutes(entries, now);
  const weekTotal = week.reduce((a, b) => a + b, 0);
  const todayEntry = data.journal.find((j) => (day(j.fm, "date") || "") === today);

  // interview
  const due = data.questions.filter((q) => isDue(day(q.fm, "next_review"), now));
  const sessions = quizSessions(data.schedule);
  const nq = nextQuiz(sessions, now);

  return {
    today,
    study: { topics: data.topics.length, chapters: chapters.length, latest: chapters[0] ?? null, second: chapters[1] ?? null, editedToday },
    exam: { rec: exam, code, date: examDate, daysLeft, passing, syllabusPct: total ? Math.round((done / total) * 100) : 0, done, total, readiness: Math.round(ready * 100), areas: prog },
    notes: { count: data.notes.length, week: notesWeek, latest: notes[0] ?? null, second: notes[1] ?? null, sorted: notes },
    links: { count: data.links.length, latest: links[0] ?? null, sorted: links },
    books: { count: data.books.length, reading: reading.length },
    goals: { active: activeGoals.length, latest: activeGoals[0] ?? null },
    tasks: { open: open.length, dueToday: dueToday.length, dueWork, dueStudy: dueToday.length - dueWork, next: dueToday[0] ?? open[0] ?? null },
    journal: { streak: st, week, weekTotal, todayWritten: !!todayEntry && num(todayEntry.fm, "minutes") > 0, entries },
    interview: { bank: data.questions.length, due: due.length, nextDue: due[0] ?? null, next: nq, sessions },
  };
}

export type Stats = ReturnType<typeof computeStats>;

export function useStats(): Stats {
  const data = useHub((s) => s.data);
  const settings = useHub((s) => s.settings);
  const minute = Math.floor(Date.now() / 60000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => computeStats(data, settings), [data, settings, minute]);
}
