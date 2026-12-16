// Tasks & calendar (spec 9.10): Work / Study sections, board with drag between
// columns, week / month calendar with time blocks, timers feeding the journal.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { day, num, str } from "../../lib/fm";
import { addDays, DOW, parseYmd, startOfWeek, ymd } from "../../lib/dates";
import { hours } from "../../lib/progress";
import { recordView, useHub } from "../../store/hub";
import { Icon } from "../../app/icons";
import { quizSessions, taskDue, useStats } from "../../app/stats";
import { TimerClock } from "../../app/Shell";
import { Btn, Chip, errText, Field, Modal, PageHead, rise, Seg, useOpener, useTab } from "../../app/ui";
import type { Rec } from "../../lib/records";

type Section = "all" | "work" | "study";
const COLS: [string, string][] = [["draft", "Draft"], ["in-progress", "In progress"], ["review", "Review"], ["done", "Done"]];
const WORK = "#e8a33d";

function NewTask({ onClose, section }: { onClose: () => void; section: Section }) {
  const [f, setF] = useState({ title: "", section: section === "all" ? "study" : section, due: ymd(new Date()), start: "", hours: "1", project: "" });
  const [err, setErr] = useState("");
  const go = async () => {
    try {
      const c = await api.createRecord("task", { title: f.title.trim(), section: f.section });
      const fields: Record<string, unknown> = { due: f.due || null, project: f.project };
      if (f.start) {
        const s = new Date(`${f.due || ymd(new Date())}T${f.start}:00`);
        fields.start = `${ymd(s)}T${f.start}:00`;
        const e = new Date(s.getTime() + Number(f.hours || 1) * 3600000);
        fields.end = `${ymd(e)}T${String(e.getHours()).padStart(2, "0")}:${String(e.getMinutes()).padStart(2, "0")}:00`;
      }
      await api.setFields(c.path, fields);
      await useHub.getState().reload("tasks");
      onClose();
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal title="New task" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary icon="plus" disabled={!f.title.trim()} onClick={go}>Create task</Btn></>}>
      <div className="col">
        <Field label="Task"><input className="field" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Config OMR6 tolerance keys" /></Field>
        <div className="g g2" style={{ gap: 10 }}>
          <Field label="Section"><Seg value={f.section} onChange={(v) => setF({ ...f, section: v })} options={[["work", "Work"], ["study", "Study"]]} /></Field>
          <Field label="Project / client"><input className="field" value={f.project} onChange={(e) => setF({ ...f, project: e.target.value })} placeholder="Client A" /></Field>
          <Field label="Due"><input className="field" type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></Field>
          <Field label="Calendar block (optional)">
            <div className="row"><input className="field" type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /><input className="field" type="number" min="0.25" step="0.25" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} style={{ width: 80 }} aria-label="Hours" /><span className="small muted">h</span></div>
          </Field>
        </div>
        {err && <div className="small" style={{ color: "var(--bad)" }}>{err}</div>}
      </div>
    </Modal>
  );
}

function Board({ tasks }: { tasks: Rec[] }) {
  const opener = useOpener();
  const patchRecord = useHub((s) => s.patchRecord);
  const toast = useHub((s) => s.toast);
  const timer = useHub((s) => s.timer);
  const startTimer = useHub((s) => s.startTimer);
  const stopTimer = useHub((s) => s.stopTimer);
  const [over, setOver] = useState<string | null>(null);
  const today = ymd(new Date());
  const move = async (path: string, status: string) => {
    patchRecord(path, { status });
    try {
      await api.setFields(path, { status, updated: new Date().toISOString().slice(0, 19) });
      if (status === "done" && timer?.path === path) await stopTimer();
    } catch (e) {
      toast(errText(e), "bad");
      void useHub.getState().reload("tasks");
    }
  };
  return (
    <div className="g g4">
      {COLS.map(([id, label], ci) => {
        const items = tasks.filter((t) => (str(t.fm, "status", "draft") || "draft") === id);
        return (
          <div key={id} className={`kcol rise ${over === id ? "dropping" : ""}`} style={rise(ci)} onDragOver={(e) => { e.preventDefault(); setOver(id); }} onDragLeave={() => setOver(null)} onDrop={(e) => { setOver(null); const p = e.dataTransfer.getData("text/hub-task"); if (p) void move(p, id); }}>
            <div className="row" style={{ justifyContent: "space-between" }}><b>{label}</b><Chip>{items.length}</Chip></div>
            {items.map((t) => {
              const work = str(t.fm, "section") === "work";
              const due = taskDue(t);
              const running = timer?.path === t.path;
              const v = recordView(t);
              return (
                <div key={t.path} className={`kcard ${running ? "running" : ""}`} draggable onDragStart={(e) => e.dataTransfer.setData("text/hub-task", t.path)} onClick={opener.click(v)} onAuxClick={opener.aux(v)} onContextMenu={opener.menu(v, str(t.fm, "title"))} style={{ cursor: "grab" }}>
                  <div className="row" style={{ gap: 6 }}>
                    <Chip tone={work ? "warn" : "acc"}>{work ? "Work" : "Study"}</Chip>
                    {str(t.fm, "project") && <Chip>{str(t.fm, "project")}</Chip>}
                    <span className="grow" />
                    {str(t.fm, "priority") === "high" && <span style={{ color: "var(--bad)" }}><Icon name="flag" /></span>}
                  </div>
                  <div style={{ fontWeight: 500 }}>{str(t.fm, "title")}</div>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    {id === "done" ? <div className="tiny" style={{ color: "var(--ok)" }}>✓ completed</div> : <div className={`tiny ${due && due < today ? "" : "muted"}`} style={due && due < today ? { color: "var(--bad)" } : undefined}>{due ? (due === today ? "due today" : due < today ? `overdue · ${due}` : `due ${parseYmd(due).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}`) : "no due date"}</div>}
                    {id !== "done" && (
                      <button className={`iconbtn tiny-ib ${running ? "on" : ""}`} aria-label={running ? "Stop timer" : "Start timer"} title={running ? "Stop timer" : "Start timer"} onClick={(e) => { e.stopPropagation(); if (running) void stopTimer(); else { if (timer) void stopTimer(); startTimer({ path: t.path, title: str(t.fm, "title"), section: str(t.fm, "section"), project: str(t.fm, "project") }); } }}>
                        <Icon name={running ? "stop" : "play"} />
                      </button>
                    )}
                  </div>
                  {num(t.fm, "minutes_spent") > 0 && <div className="tiny muted">{hours(num(t.fm, "minutes_spent"))} logged</div>}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

function Calendar({ tasks }: { tasks: Rec[] }) {
  const [view, setView] = useState<"week" | "month">("week");
  const [anchor, setAnchor] = useState(() => new Date());
  const [layers, setLayers] = useState({ exam: true, quiz: true, journal: true });
  const opener = useOpener();
  const tab = useTab();
  const stats = useStats();
  const journal = useHub((s) => s.data.journal);
  const schedule = useHub((s) => s.data.schedule);
  const today = ymd(new Date());
  const mon = startOfWeek(anchor);
  const days = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  const blocks = tasks.filter((t) => str(t.fm, "start").length > 10);
  const hoursUsed = blocks.flatMap((t) => [new Date(str(t.fm, "start")).getHours(), new Date(str(t.fm, "end") || str(t.fm, "start")).getHours()]);
  const quizzes = layers.quiz ? quizSessions(schedule) : [];
  quizzes.forEach((q) => hoursUsed.push(Number(q.time.split(":")[0])));
  const h0 = Math.max(0, Math.min(8, ...hoursUsed));
  const h1 = Math.min(24, Math.max(18, ...hoursUsed.map((h) => h + 1)));
  const HR = 52;
  const journalDays = new Set(layers.journal ? journal.filter((j) => num(j.fm, "minutes") > 0).map((j) => day(j.fm, "date")) : []);
  const examDay = layers.exam ? stats.exam.date : "";

  const shift = (n: number) => setAnchor(view === "week" ? addDays(anchor, n * 7) : new Date(anchor.getFullYear(), anchor.getMonth() + n, 1));
  const title = view === "week" ? `Week of ${mon.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : anchor.toLocaleDateString("en-GB", { month: "long", year: "numeric" });

  return (
    <div className="card rise" style={{ marginTop: 18 }}>
      <div className="row wrap" style={{ justifyContent: "space-between", marginBottom: 8 }}>
        <div className="row wrap">
          <button className="iconbtn" aria-label="Previous" onClick={() => shift(-1)}><Icon name="back" /></button>
          <button className="iconbtn" aria-label="Next" onClick={() => shift(1)}><Icon name="chev" /></button>
          <h3 style={{ margin: 0 }}>{title}</h3>
          <Btn small ghost onClick={() => setAnchor(new Date())}>Today</Btn>
          <Chip tone={layers.exam ? "acc" : undefined} icon="flag" onClick={() => setLayers({ ...layers, exam: !layers.exam })}>Exam {stats.exam.date ? parseYmd(stats.exam.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""}</Chip>
          <Chip tone={layers.quiz ? "acc" : undefined} icon="bell" onClick={() => setLayers({ ...layers, quiz: !layers.quiz })}>Quizzes</Chip>
          <Chip tone={layers.journal ? "acc" : undefined} icon="pen" onClick={() => setLayers({ ...layers, journal: !layers.journal })}>Journal days</Chip>
        </div>
        <Seg value={view} onChange={setView} options={[["month", "Month"], ["week", "Week"]]} />
      </div>
      {view === "week" ? (
        <div className="cal" style={{ height: 60 + (h1 - h0) * HR }}>
          <div />
          {days.map((d) => {
            const k = ymd(d);
            return (
              <div key={k} className={`hd ${k === today ? "today" : ""}`}>
                {d.toLocaleDateString("en-GB", { weekday: "short" })}
                <b>{d.getDate()}</b>
                <span className="hd-dots">{journalDays.has(k) && <i title="Journal written" className="jdot" />}{examDay === k && <i title="Exam" className="edot" />}</span>
              </div>
            );
          })}
          {Array.from({ length: h1 - h0 }, (_, i) => (
            <div key={i} style={{ display: "contents" }}>
              <div className="hr">{String(h0 + i).padStart(2, "0")}:00</div>
              {days.map((d) => <div key={ymd(d)} className="cell" />)}
            </div>
          ))}
          {blocks.map((t) => {
            const s = new Date(str(t.fm, "start"));
            const e = str(t.fm, "end") ? new Date(str(t.fm, "end")) : new Date(s.getTime() + 3600000);
            const col = days.findIndex((d) => ymd(d) === ymd(s));
            if (col < 0) return null;
            const top = 60 + (s.getHours() + s.getMinutes() / 60 - h0) * HR + 2;
            const h = Math.max(22, ((e.getTime() - s.getTime()) / 3600000) * HR - 4);
            const work = str(t.fm, "section") === "work";
            const v = recordView(t);
            const p2 = (n: number) => String(n).padStart(2, "0");
            return (
              <div key={t.path} className={`ev ${str(t.fm, "status") === "done" ? "done" : ""}`} onClick={opener.click(v)} style={{ left: `calc(56px + (100% - 56px)/7*${col} + 3px)`, width: "calc((100% - 56px)/7 - 6px)", top, height: h, background: work ? WORK : "var(--accent)", cursor: "pointer" }}>
                {str(t.fm, "title")}
                <small>{p2(s.getHours())}:{p2(s.getMinutes())} - {p2(e.getHours())}:{p2(e.getMinutes())}</small>
              </div>
            );
          })}
          {days.flatMap((d, col) =>
            quizzes.filter((q) => q.days.includes(DOW[d.getDay()])).map((q, qi) => {
              const [hh, mm] = q.time.split(":").map(Number);
              const top = 60 + (hh + (mm || 0) / 60 - h0) * HR + 2;
              return (
                <div key={`${ymd(d)}-q${qi}`} className="ev" onClick={() => tab.nav({ kind: "module", module: "interview" })} style={{ left: `calc(56px + (100% - 56px)/7*${col} + 3px)`, width: "calc((100% - 56px)/7 - 6px)", top, height: 30, background: "#c2185b", cursor: "pointer" }}>
                  Quiz · {q.questions} Qs<small>{q.time}</small>
                </div>
              );
            }),
          )}
        </div>
      ) : (
        <MonthGrid anchor={anchor} tasks={tasks} journalDays={journalDays} examDay={examDay} onDay={(d) => { setAnchor(d); setView("week"); }} />
      )}
    </div>
  );
}

function MonthGrid({ anchor, tasks, journalDays, examDay, onDay }: { anchor: Date; tasks: Rec[]; journalDays: Set<string>; examDay: string; onDay: (d: Date) => void }) {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = startOfWeek(first);
  const today = ymd(new Date());
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  return (
    <div className="month">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="mhd">{d}</div>)}
      {cells.map((d) => {
        const k = ymd(d);
        const items = tasks.filter((t) => (str(t.fm, "start").slice(0, 10) || taskDue(t)) === k);
        return (
          <button key={k} className={`mcell ${d.getMonth() !== anchor.getMonth() ? "out" : ""} ${k === today ? "today" : ""}`} onClick={() => onDay(d)}>
            <span className="mnum">{d.getDate()}{journalDays.has(k) && <i className="jdot" />}{examDay === k && <i className="edot" />}</span>
            {items.slice(0, 3).map((t) => <span key={t.path} className="mev" style={{ background: str(t.fm, "section") === "work" ? WORK : "var(--accent)" }}>{str(t.fm, "title")}</span>)}
            {items.length > 3 && <span className="tiny muted">+{items.length - 3} more</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Tasks() {
  const all = useHub((s) => s.data.tasks);
  const ensure = useHub((s) => s.ensure);
  const timer = useHub((s) => s.timer);
  const stopTimer = useHub((s) => s.stopTimer);
  const stats = useStats();
  const [sec, setSec] = useState<Section>("all");
  const [adding, setAdding] = useState(false);
  useEffect(() => ensure("tasks", "interview", "journal", "exams"), [ensure]);
  const tasks = all.filter((t) => sec === "all" || str(t.fm, "section") === sec);
  const mon = ymd(startOfWeek(new Date()));
  const weekWork = all.filter((t) => str(t.fm, "section") === "work" && str(t.fm, "updated") >= mon).reduce((a, t) => a + num(t.fm, "minutes_spent"), 0);

  return (
    <>
      <PageHead crumbs={["Tasks & calendar"]} title="Time tracker">
        <Seg value={sec} onChange={setSec} label="Section" options={[["all", "All"], ["work", "Work"], ["study", "Study"]]} />
        <Btn primary icon="plus" onClick={() => setAdding(true)}>New task</Btn>
      </PageHead>
      <div className="g g4" style={{ marginBottom: 18 }}>
        <div className="tracker rise" style={{ background: "linear-gradient(135deg,#e8a33d,#d9622b)", ...rise(0) }}>
          <div className="row" style={{ justifyContent: "space-between" }}><b>{timer ? `${timer.section === "work" ? "Work" : "Study"}${timer.project ? ` · ${timer.project}` : ""}` : "No timer running"}</b>{timer && <button className="trackbtn" aria-label="Stop timer" onClick={() => void stopTimer()}><Icon name="stop" /></button>}</div>
          <div style={{ fontSize: 26, fontWeight: 300, fontVariantNumeric: "tabular-nums" }}>{timer ? <TimerClock since={timer.startedAt} /> : "00:00:00"}</div>
          <div className="tiny trunc" style={{ opacity: 0.9 }}>{timer ? `${timer.title} · running` : "Press ▶ on a task card to start"}</div>
        </div>
        <div className="tracker rise" style={{ background: "linear-gradient(135deg,var(--accent),color-mix(in srgb,var(--accent) 60%,#000))", ...rise(1) }}>
          <div className="row" style={{ justifyContent: "space-between" }}><b>Study · this week</b><Icon name="book" /></div>
          <div style={{ fontSize: 26, fontWeight: 300 }}>{hours(stats.journal.weekTotal)}</div>
          <div className="tiny" style={{ opacity: 0.9 }}>Study timers add to your journal minutes</div>
        </div>
        <div className="card kpi rise" style={rise(2)}><div className="l"><Icon name="check" />Due today</div><div className="v">{stats.tasks.dueToday}</div><div className="tiny muted">{stats.tasks.dueWork} Work · {stats.tasks.dueStudy} Study</div></div>
        <div className="card kpi rise" style={rise(3)}><div className="l"><Icon name="clock" />This week</div><div className="v">{hours(weekWork + stats.journal.weekTotal)}</div><div className="tiny muted">Work {hours(weekWork)} · Study {hours(stats.journal.weekTotal)}</div></div>
      </div>
      <Board tasks={tasks} />
      <Calendar tasks={tasks} />
      {adding && <NewTask section={sec} onClose={() => setAdding(false)} />}
    </>
  );
}
