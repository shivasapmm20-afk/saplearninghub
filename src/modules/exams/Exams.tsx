// Exam & goals (spec 9.2, 9.3): countdown, readiness, heatmap, goals, attempts.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { day, list, str } from "../../lib/fm";
import { shortDate } from "../../lib/dates";
import { daysTo, weakestTopics } from "../../lib/progress";
import { recordView, useHub } from "../../store/hub";
import { Icon } from "../../app/icons";
import { leaves } from "../../lib/md";
import { useStats } from "../../app/stats";
import { Bar, Btn, Chip, errText, Field, InlineInput, Modal, PageHead, rise, useOpener, useTab } from "../../app/ui";

function NewGoal({ onClose }: { onClose: () => void }) {
  const [t, setT] = useState("");
  const [err, setErr] = useState("");
  const tab = useTab();
  const go = async () => {
    try {
      const c = await api.createRecord("goal", { title: t.trim() });
      await useHub.getState().reload("goals");
      onClose();
      tab.open({ kind: "record", path: c.path, title: t.trim(), type: "goal" }, "tab");
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal title="New goal" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary icon="plus" disabled={!t.trim()} onClick={go}>Create goal</Btn></>}>
      <Field label="Goal"><input className="field" value={t} onChange={(e) => setT(e.target.value)} placeholder="Pass C_TS452 first attempt" onKeyDown={(e) => e.key === "Enter" && t.trim() && go()} /></Field>
      {err && <div className="small" style={{ color: "var(--bad)", marginTop: 8 }}>{err}</div>}
    </Modal>
  );
}

function NewExam({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ code: "", name: "", passing_score: "76" });
  const [err, setErr] = useState("");
  const go = async () => {
    try {
      await api.createRecord("exam", f);
      await useHub.getState().reload("exams");
      onClose();
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal title="New exam" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary icon="plus" disabled={!f.code.trim()} onClick={go}>Create exam</Btn></>}>
      <div className="col">
        <Field label="Exam code"><input className="field" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="C_TS452" /></Field>
        <Field label="Name"><input className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="S/4HANA Sourcing and Procurement" /></Field>
        <Field label="Cut score %"><input className="field" type="number" value={f.passing_score} onChange={(e) => setF({ ...f, passing_score: e.target.value })} /></Field>
        {err && <div className="small" style={{ color: "var(--bad)" }}>{err}</div>}
      </div>
    </Modal>
  );
}

interface Attempt { date: string; score: number; result: string }

export function Exams() {
  const s = useStats();
  const goals = useHub((x) => x.data.goals);
  const exams = useHub((x) => x.data.exams);
  const sessions = useHub((x) => x.data.sessions);
  const ensure = useHub((x) => x.ensure);
  const toast = useHub((x) => x.toast);
  const updateSettings = useHub((x) => x.updateSettings);
  const opener = useOpener();
  const [newGoal, setNewGoal] = useState(false);
  const [newExam, setNewExam] = useState(false);
  const [attempt, setAttempt] = useState({ date: "", score: "" });
  useEffect(() => ensure("exams", "goals", "interview"), [ensure]);

  const exam = s.exam.rec;
  const attempts = (Array.isArray(exam?.fm.attempts) ? exam!.fm.attempts : []) as Attempt[];

  const setExamField = async (k: string, v: unknown) => {
    if (!exam) return;
    try {
      await api.setFields(exam.path, { [k]: v });
      await useHub.getState().reload("exams");
      if (k === "exam_date") void updateSettings("profile", { exam_date: v as string });
    } catch (e) {
      toast(errText(e), "bad");
    }
  };

  const logAttempt = async () => {
    const score = Number(attempt.score);
    if (!attempt.date || !Number.isFinite(score)) return;
    const result = score >= s.exam.passing ? "pass" : "fail";
    await setExamField("attempts", [...attempts, { date: attempt.date, score, result }]);
    if (result === "pass") await setExamField("status", "passed");
    setAttempt({ date: "", score: "" });
  };

  // average self-grade over the last 30 days from interview session logs
  const grades = sessions.flatMap((r) => (Array.isArray(r.fm.results) ? (r.fm.results as { topic?: string; score?: number }[]) : []).map((g) => ({ topic: String(g.topic ?? ""), score: Number(g.score ?? 0), date: day(r.fm, "date") })));
  const weak = weakestTopics(grades);
  const avg = grades.length ? grades.reduce((a, g) => a + g.score, 0) / grades.length : 0;
  const avgLabel = !grades.length ? "—" : avg >= 3.5 ? "Easy" : avg >= 2.75 ? "Good" : avg >= 1.75 ? "Hard" : "Again";

  return (
    <>
      <PageHead crumbs={["Exam & goals", s.exam.code || "—"]} title={exam ? `${s.exam.code} · ${str(exam.fm, "name")}` : "Exam & goals"} sub={exam ? `cut score ${s.exam.passing}% · status ${str(exam.fm, "status", "preparing")}` : undefined}>
        {exams.length > 1 && (
          <select className="field slim" style={{ width: 150 }} aria-label="Target exam" value={s.exam.code} onChange={(e) => void updateSettings("profile", { target_exam: e.target.value })}>
            {exams.map((e) => <option key={e.path}>{str(e.fm, "code")}</option>)}
          </select>
        )}
        <Btn icon="plus" onClick={() => setNewExam(true)}>New exam</Btn>
        <Btn primary icon="plus" onClick={() => setNewGoal(true)}>New goal</Btn>
      </PageHead>
      <div className="g g4">
        <div className="card rise countdown" style={rise(0)}>
          <div className="small" style={{ opacity: 0.9 }}>
            Exam date ·{" "}
            <InlineInput className="dateinvis" type="date" label="Exam date" value={s.exam.date} onCommit={(v) => void setExamField("exam_date", v || null)} />
          </div>
          <div style={{ fontSize: 52, fontWeight: 300, lineHeight: 1.1 }}>{s.exam.daysLeft ?? "—"}</div>
          <div>{s.exam.daysLeft === null ? "pick a date above" : s.exam.daysLeft < 0 ? "days since the exam" : "days to go"}</div>
        </div>
        <div className="card kpi rise" style={rise(1)}><div className="l"><Icon name="target" />Readiness (weighted)</div><div className="v">{s.exam.readiness}%</div><div className="tiny muted">target 85% before booking a slot</div></div>
        <div className="card kpi rise" style={rise(2)}><div className="l"><Icon name="tree" />Objectives ticked</div><div className="v">{s.exam.done} / {s.exam.total}</div><Bar value={s.exam.syllabusPct} style={{ marginTop: 8 }} /></div>
        <div className="card kpi rise" style={rise(3)}><div className="l"><Icon name="quiz" />Avg quiz grade · 30 d</div><div className="v">{avgLabel}</div><div className="tiny muted">{weak[0] ? `weakest: ${weak[0].topic}` : "grade questions in Interview prep"}</div></div>
      </div>
      <div className="g" style={{ gridTemplateColumns: "minmax(0,1.3fr) minmax(0,1fr)", marginTop: 18 }}>
        <div className="card rise">
          <h3>Confidence heatmap by area</h3>
          <div style={{ display: "grid", gridTemplateColumns: "170px repeat(5,1fr)", gap: 4, fontSize: 12 }}>
            <div />
            {[1, 2, 3, 4, 5].map((n) => <div key={n} className="muted" style={{ textAlign: "center" }}>★{n}</div>)}
            {s.exam.areas.map((a) => {
              const counts = [1, 2, 3, 4, 5].map((n) => leaves(a.objectives).filter((o) => o.confidence === n).length);
              return [
                <div key={a.rec.path} style={{ padding: "6px 0" }} className="trunc">{str(a.rec.fm, "area")}</div>,
                ...counts.map((v, i) => (
                  <div key={`${a.rec.path}-${i}`} className="heatcell" style={{ background: `color-mix(in srgb,var(--accent) ${Math.min(100, v * 22)}%,var(--surface2))`, color: v > 2 ? "#fff" : undefined }}>{v || ""}</div>
                )),
              ];
            })}
          </div>
          {s.exam.areas.length === 0 && <div className="small muted">No syllabus areas yet.</div>}
        </div>
        <div className="col" style={{ gap: 18 }}>
          <div className="card rise">
            <h3>Goals</h3>
            {goals.length === 0 && <div className="small muted">No goals yet. <button className="linkbtn" onClick={() => setNewGoal(true)}>Create one</button></div>}
            {goals.map((g) => {
              const st = str(g.fm, "status", "active");
              const linked = list(g.fm, "exams");
              const p = linked.some((c) => c.toLowerCase() === s.exam.code.toLowerCase()) ? s.exam.readiness : null;
              const due = day(g.fm, "target_date");
              const left = daysTo(due);
              return (
                <div key={g.path} style={{ padding: "8px 0", borderBottom: ".5px solid var(--hair)", cursor: "pointer" }} onClick={opener.click(recordView(g))} onContextMenu={opener.menu(recordView(g), str(g.fm, "title"))}>
                  <div className="row"><b className="grow small">{str(g.fm, "title")}</b><Chip tone={st === "active" ? "ok" : st === "done" ? "info" : undefined}>{st}</Chip></div>
                  <div className="row" style={{ marginTop: 6 }}>
                    {p !== null ? <Bar value={p} style={{ flex: 1 }} /> : <span className="grow tiny muted">{linked.length ? `linked: ${linked.join(", ")}` : "link an exam to track progress"}</span>}
                    <span className="tiny muted">{p !== null ? `${p}% · ` : ""}{due ? `${shortDate(due)}${left !== null && left >= 0 ? ` · ${left} d` : ""}` : "no date"}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="card rise">
            <h3>Attempts</h3>
            {attempts.length === 0 && <div className="small muted">No attempts yet. Log one after the exam: date, score, result.</div>}
            {attempts.map((a, i) => (
              <div key={i} className="listrow small"><span className="grow">{shortDate(String(a.date))}</span><b>{a.score}%</b><Chip tone={a.result === "pass" ? "ok" : "bad"}>{a.result}</Chip></div>
            ))}
            {exam && (
              <form className="row" style={{ marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); void logAttempt(); }}>
                <input className="field slim" type="date" aria-label="Attempt date" value={attempt.date} onChange={(e) => setAttempt({ ...attempt, date: e.target.value })} />
                <input className="field slim" type="number" placeholder="Score %" aria-label="Score" style={{ width: 100 }} value={attempt.score} onChange={(e) => setAttempt({ ...attempt, score: e.target.value })} />
                <Btn small type="submit" disabled={!attempt.date || !attempt.score}>Log</Btn>
              </form>
            )}
          </div>
        </div>
      </div>
      {newGoal && <NewGoal onClose={() => setNewGoal(false)} />}
      {newExam && <NewExam onClose={() => setNewExam(false)} />}
    </>
  );
}
