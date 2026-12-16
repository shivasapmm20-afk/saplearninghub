// Interview prep (spec 9.8): question bank, self-graded simulator with SM-2
// spaced repetition, quiz schedule, weakest topics. No AI grading.
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { day, num, str } from "../../lib/fm";
import { sectionText } from "../../lib/md";
import { GRADE_SCORE, GRADES, isDue, preview, review, shuffle, type Grade } from "../../lib/srs";
import { weakestTopics } from "../../lib/progress";
import { hhmm, ymd } from "../../lib/dates";
import { recordView, useHub } from "../../store/hub";
import { Icon } from "../../app/icons";
import { quizSessions, useStats, type QuizSession } from "../../app/stats";
import { Bar, Btn, Card, Chip, Empty, errText, Field, Modal, PageHead, Seg, useOpener, useTab } from "../../app/ui";
import type { Rec } from "../../lib/records";

const DIFF_TONE: Record<string, "ok" | "warn" | "bad" | undefined> = { easy: "ok", medium: undefined, hard: "warn" };

function AddQuestion({ onClose, topics }: { onClose: () => void; topics: string[] }) {
  const [q, setQ] = useState("");
  const [topic, setTopic] = useState(topics[0] ?? "");
  const [err, setErr] = useState("");
  const tab = useTab();
  const go = async () => {
    try {
      const c = await api.createRecord("question", { question: q.trim(), topic: topic.trim() });
      await useHub.getState().reload("interview");
      onClose();
      tab.open({ kind: "record", path: c.path, title: q.trim(), type: "question" }, "tab");
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal title="Add interview question" onClose={onClose} width={560} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary icon="plus" disabled={!q.trim()} onClick={go}>Add and write the answer</Btn></>}>
      <div className="col">
        <Field label="Question"><textarea className="field" rows={3} value={q} onChange={(e) => setQ(e.target.value)} placeholder="How does the system find the G/L account for a GR against a stock PO?" /></Field>
        <Field label="Topic">
          <input className="field" list="q-topics" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Account Determination" />
          <datalist id="q-topics">{topics.map((t) => <option key={t} value={t} />)}</datalist>
        </Field>
        {err && <div className="small" style={{ color: "var(--bad)" }}>{err}</div>}
      </div>
    </Modal>
  );
}

interface Result { path: string; question: string; topic: string; grade: Grade; score: number; seconds: number }

function yamlEsc(s: string) {
  return JSON.stringify(s);
}

async function saveSession(results: Result[], mode: string) {
  const now = new Date();
  const stamp = `${ymd(now)}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
  const lines = results.map((r) => `  - {question: ${yamlEsc(r.question)}, topic: ${yamlEsc(r.topic)}, grade: ${r.grade}, score: ${r.score}, seconds: ${r.seconds}}`);
  const raw = `---\ntype: quiz-session\ndate: ${ymd(now)}\nmode: ${mode}\nquestions: ${results.length}\nresults:\n${lines.join("\n")}\n---\n`;
  await api.writeFile(`07-interview/sessions/${stamp}.md`, raw);
}

function Simulator({ queue, mode, onDone }: { queue: Rec[]; mode: string; onDone: () => void }) {
  const [i, setI] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [started, setStarted] = useState(Date.now());
  const [results, setResults] = useState<Result[]>([]);
  const [paused, setPaused] = useState(false);
  const [, tick] = useState(0);
  const toast = useHub((s) => s.toast);
  const patchRecord = useHub((s) => s.patchRecord);
  const limit = mode === "mock-interview" ? 120 : 0;
  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [paused]);

  const q = queue[i];
  const done = !q;
  const elapsed = Math.floor((Date.now() - started) / 1000);
  const left = limit ? Math.max(0, limit - elapsed) : 0;

  const grade = async (g: Grade) => {
    const prev = { interval_days: num(q.fm, "interval_days"), ease: num(q.fm, "ease", 2.5) };
    const next = review(prev, g);
    const res: Result = { path: q.path, question: str(q.fm, "question"), topic: str(q.fm, "topic"), grade: g, score: GRADE_SCORE[g], seconds: elapsed };
    const all = [...results, res];
    setResults(all);
    try {
      await api.setFields(q.path, { ...next, updated: new Date().toISOString().slice(0, 19) });
      patchRecord(q.path, { ...next });
    } catch (e) {
      toast(errText(e), "bad");
    }
    setRevealed(false);
    setStarted(Date.now());
    setI(i + 1);
    if (i + 1 >= queue.length) {
      try {
        await saveSession(all, mode);
        void useHub.getState().reload("interview");
      } catch (e) {
        toast(`Session log not saved: ${errText(e)}`, "bad");
      }
    }
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT" || (e.target as HTMLElement).tagName === "TEXTAREA" || done) return;
      if (e.key === " " && !revealed) { e.preventDefault(); setRevealed(true); }
      if (revealed && ["1", "2", "3", "4"].includes(e.key)) void grade(GRADES[Number(e.key) - 1]);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  if (done) {
    const avg = results.reduce((a, r) => a + r.score, 0) / Math.max(1, results.length);
    return (
      <div className="card qcard rise" style={{ textAlign: "center" }}>
        <div style={{ fontSize: 44 }}>🎯</div>
        <h2 style={{ margin: "6px 0" }}>Session complete</h2>
        <div className="muted">{results.length} question{results.length === 1 ? "" : "s"} · average {avg.toFixed(1)} of 4 · saved to your session log</div>
        <div className="row wrap" style={{ justifyContent: "center", gap: 8, marginTop: 16 }}>
          {GRADES.map((g) => <Chip key={g}>{g[0].toUpperCase() + g.slice(1)} · {results.filter((r) => r.grade === g).length}</Chip>)}
        </div>
        <Btn primary style={{ marginTop: 20 }} onClick={onDone}>Back to the bank</Btn>
      </div>
    );
  }

  const prev = preview({ interval_days: num(q.fm, "interval_days"), ease: num(q.fm, "ease", 2.5) });
  const answer = sectionText(q.body, "Model answer");
  const follow = sectionText(q.body, "Common follow-ups");
  return (
    <div className="quiz col" style={{ gap: 16, maxWidth: "none" }}>
      <div className="row">
        <Bar value={(i / queue.length) * 100} style={{ flex: 1 }} />
        <Chip>Question {i + 1} of {queue.length}</Chip>
        {limit > 0 && <Chip tone={left < 20 ? "bad" : "info"} icon="clock">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} left</Chip>}
        <Btn small icon={paused ? "play" : "pause"} onClick={() => setPaused(!paused)}>{paused ? "Resume" : "Pause"}</Btn>
        <Btn small ghost icon="x" onClick={onDone}>End</Btn>
      </div>
      <div className="card qcard rise" key={q.path}>
        <div className="row" style={{ marginBottom: 12, gap: 8 }}>
          {str(q.fm, "topic") && <Chip tone="acc">{str(q.fm, "topic")}</Chip>}
          <Chip tone={DIFF_TONE[str(q.fm, "difficulty")]}>{str(q.fm, "difficulty", "medium")}</Chip>
          {str(q.fm, "asked_at") && <Chip>asked at: {str(q.fm, "asked_at")}</Chip>}
        </div>
        {str(q.fm, "question")}
      </div>
      {revealed ? (
        <>
          <div className="card editor rise">
            <h2 style={{ marginTop: 0 }}>Model answer</h2>
            <div className="prewrap">{answer || <span className="muted">No model answer written yet. Open the question to add one.</span>}</div>
            {follow && <><h2>Common follow-ups</h2><div className="prewrap">{follow}</div></>}
          </div>
          <div className="grade">
            {GRADES.map((g, n) => (
              <button key={g} onClick={() => void grade(g)} className={`g-${g}`}>
                {g[0].toUpperCase() + g.slice(1)}
                <small>next in {prev[g]} day{prev[g] === 1 ? "" : "s"} · key {n + 1}</small>
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="card" style={{ textAlign: "center", padding: 30 }}>
          <div className="muted" style={{ marginBottom: 14 }}>Answer out loud, then check yourself. No AI grading: you grade it.</div>
          <Btn primary icon="eye" onClick={() => setRevealed(true)}>Reveal answer <kbd style={{ marginLeft: 6 }}>Space</kbd></Btn>
        </div>
      )}
    </div>
  );
}

function ScheduleCard({ sessions }: { sessions: QuizSession[] }) {
  const schedule = useHub((s) => s.data.schedule);
  const toast = useHub((s) => s.toast);
  const [edit, setEdit] = useState(false);
  const [rows, setRows] = useState(sessions);
  useEffect(() => setRows(sessions), [sessions]);
  const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const save = async () => {
    const value = rows.map((r) => ({ days: r.days, time: r.time, questions: r.questions, ...(r.topics.length ? { topics: r.topics } : {}), mode: r.mode }));
    try {
      if (schedule) await api.setFields(schedule.path, { sessions: value });
      else await api.writeFile("07-interview/_schedule.md", `---\ntype: quiz-schedule\ntimezone: Asia/Kolkata\nsessions: ${JSON.stringify(value)}\n---\n`);
      await useHub.getState().reload("interview");
      setEdit(false);
      toast("Quiz schedule saved", "ok");
    } catch (e) {
      toast(errText(e), "bad");
    }
  };
  return (
    <Card title="Quiz schedule" actions={<Btn small ghost icon={edit ? "check" : "edit"} onClick={() => (edit ? void save() : setEdit(true))}>{edit ? "Save" : "Edit"}</Btn>}>
      {!edit && sessions.length === 0 && <div className="small muted">No quizzes scheduled. Click Edit to add one.</div>}
      {!edit && sessions.map((s, i) => (
        <div key={i} className="listrow"><Icon name="bell" /><div className="grow small"><b>{s.days.length === 7 ? "Daily" : s.days.map((d) => d[0].toUpperCase() + d.slice(1)).join(", ")} {s.time}</b><div className="tiny muted">{s.mode === "mock-interview" ? "Mock interview" : "Review"} · {s.questions} Qs{s.topics.length ? ` · ${s.topics.join(", ")}` : " · all topics"}</div></div></div>
      ))}
      {edit && (
        <div className="col" style={{ gap: 10 }}>
          {rows.map((r, i) => (
            <div key={i} className="fbox" style={{ gap: 6 }}>
              <div className="row wrap" style={{ gap: 4 }}>
                {DAYS.map((d) => (
                  <button key={d} className={`chip clickable ${r.days.includes(d) ? "acc" : ""}`} onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, days: x.days.includes(d) ? x.days.filter((y) => y !== d) : [...x.days, d] } : x)))}>{d}</button>
                ))}
              </div>
              <div className="row">
                <input className="field slim" type="time" aria-label="Time" value={r.time} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))} style={{ width: 110 }} />
                <input className="field slim" type="number" aria-label="Questions" value={r.questions} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, questions: Number(e.target.value) } : x)))} style={{ width: 70 }} />
                <select className="field slim" aria-label="Mode" value={r.mode} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, mode: e.target.value } : x)))}>
                  <option value="review">Review</option>
                  <option value="mock-interview">Mock interview</option>
                </select>
                <button className="iconbtn" aria-label="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Icon name="trash" /></button>
              </div>
            </div>
          ))}
          <Btn small icon="plus" onClick={() => setRows([...rows, { days: ["mon", "wed", "fri"], time: "20:00", questions: 10, topics: [], mode: "review" }])}>Add a quiz time</Btn>
        </div>
      )}
      <div className="tiny muted" style={{ marginTop: 8 }}>A reminder pops up at each time while the app is open · Asia/Kolkata</div>
    </Card>
  );
}

export function Interview() {
  const questions = useHub((s) => s.data.questions);
  const sessionsLog = useHub((s) => s.data.sessions);
  const schedule = useHub((s) => s.data.schedule);
  const ensure = useHub((s) => s.ensure);
  const stats = useStats();
  const opener = useOpener();
  const [running, setRunning] = useState<{ queue: Rec[]; mode: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [topic, setTopic] = useState("");
  const [show, setShow] = useState<"due" | "all">("due");
  useEffect(() => ensure("interview"), [ensure]);

  const topics = useMemo(() => [...new Set(questions.map((q) => str(q.fm, "topic")).filter(Boolean))].sort(), [questions]);
  const sessions = quizSessions(schedule);
  const due = questions.filter((q) => isDue(day(q.fm, "next_review")));
  const list = (show === "due" ? due : questions).filter((q) => !topic || str(q.fm, "topic") === topic);

  const start = (mode: string, count: number, onlyTopics: string[] = []) => {
    let pool = due.filter((q) => !onlyTopics.length || onlyTopics.includes(str(q.fm, "topic")));
    if (topic) pool = pool.filter((q) => str(q.fm, "topic") === topic);
    if (!pool.length) pool = questions.filter((q) => !topic || str(q.fm, "topic") === topic);
    setRunning({ queue: shuffle(pool).slice(0, count), mode });
  };

  const grades = sessionsLog.flatMap((r) => (Array.isArray(r.fm.results) ? (r.fm.results as { topic?: string; score?: number }[]) : []).map((g) => ({ topic: String(g.topic ?? ""), score: Number(g.score ?? 0), date: day(r.fm, "date") })));
  const weak = weakestTopics(grades).slice(0, 4);
  const nq = stats.interview.next;

  return (
    <>
      <PageHead crumbs={["Interview prep", running ? (running.mode === "mock-interview" ? "Mock interview" : "Review session") : "Question bank"]} title={running ? "Simulator" : "Interview prep"}>
        {!running && (
          <>
            <Btn icon="plus" onClick={() => setAdding(true)}>Add question</Btn>
            <Btn icon="quiz" onClick={() => start("mock-interview", 10)} disabled={!questions.length}>Mock interview</Btn>
            <Btn primary icon="play" onClick={() => start("review", nq?.session.questions ?? 10, nq?.session.topics)} disabled={!questions.length}>Start review · {Math.min(due.length || questions.length, nq?.session.questions ?? 10)} Qs</Btn>
          </>
        )}
      </PageHead>
      <div className="g" style={{ gridTemplateColumns: "minmax(0,1fr) 300px", alignItems: "start" }}>
        {running ? (
          <Simulator queue={running.queue} mode={running.mode} onDone={() => setRunning(null)} />
        ) : questions.length === 0 ? (
          <Card><Empty icon="quiz" title="Add your first interview question" text="Write the question and your model answer. The simulator asks them back on a spaced-repetition schedule and you grade yourself." action={<Btn primary icon="plus" onClick={() => setAdding(true)}>Add question</Btn>} /></Card>
        ) : (
          <div className="card" style={{ padding: "8px 14px" }}>
            <div className="row wrap" style={{ padding: "6px 0 10px", gap: 8 }}>
              <Seg value={show} onChange={setShow} label="Show" options={[["due", `Due today · ${due.length}`], ["all", `All · ${questions.length}`]]} />
              <select className="field slim" style={{ width: 200 }} aria-label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)}>
                <option value="">All topics</option>
                {topics.map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>
            {list.length === 0 && <div className="small muted" style={{ padding: 14 }}>Nothing due. Nice work. Switch to All to browse the bank.</div>}
            {list.map((q) => {
              const v = recordView(q);
              return (
                <div key={q.path} className="listrow" style={{ cursor: "pointer" }} onClick={opener.click(v)} onAuxClick={opener.aux(v)} onContextMenu={opener.menu(v, "Question")}>
                  <Icon name="quiz" />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="small" style={{ fontWeight: 500 }}>{str(q.fm, "question")}</div>
                    <div className="tiny muted">{str(q.fm, "topic") || "General"} · next review {day(q.fm, "next_review") || "today"} · every {num(q.fm, "interval_days")} d</div>
                  </div>
                  <Chip tone={DIFF_TONE[str(q.fm, "difficulty")]}>{str(q.fm, "difficulty", "medium")}</Chip>
                </div>
              );
            })}
          </div>
        )}
        <div className="col" style={{ gap: 14 }}>
          <ScheduleCard sessions={sessions} />
          {nq && <Card title="Next quiz"><div style={{ fontSize: 26, fontWeight: 700 }}>{hhmm(nq.at)}</div><div className="small muted">{nq.at.toLocaleDateString("en-GB", { weekday: "long" })} · {nq.session.mode === "mock-interview" ? "mock interview" : "review"} · {nq.session.questions} Qs</div></Card>}
          <Card title="Weakest topics · 30 days">
            {weak.length === 0 && <div className="small muted">Grade a few sessions to see weak spots.</div>}
            {weak.map((w) => (
              <div key={w.topic} className="row" style={{ margin: "8px 0" }}><span className="small grow trunc">{w.topic}</span><Bar value={(w.avg / 4) * 100} color="var(--warn)" style={{ width: 90 }} /></div>
            ))}
          </Card>
          <Card title="Question bank"><div style={{ fontSize: 28, fontWeight: 700 }}>{questions.length}</div><div className="small muted">{due.length} due today · {questions.filter((q) => num(q.fm, "interval_days") === 0).length} new</div></Card>
        </div>
      </div>
      {adding && <AddQuestion topics={topics} onClose={() => setAdding(false)} />}
    </>
  );
}
