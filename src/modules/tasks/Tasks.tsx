// Tasks & calendar (spec 9.10, simplified on request): a plain month calendar
// like a team calendar. Click a day to add a task for it, tick a task to mark
// it done, tick again to reopen. Work / Study sections stay as a filter.
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { str } from "../../lib/fm";
import { addDays, parseYmd, startOfWeek, ymd } from "../../lib/dates";
import { recordView, useHub, type MenuItem } from "../../store/hub";
import { Icon } from "../../app/icons";
import { taskDue, useStats } from "../../app/stats";
import { binRecord, Btn, Chip, errText, Field, Modal, PageHead, Seg } from "../../app/ui";
import type { Rec } from "../../lib/records";
import { grad, GradTiles } from "../../app/Colour";

type Section = "all" | "work" | "study";
const WORK = "#e8a33d";
const isDone = (t: Rec) => str(t.fm, "status") === "done";
const nice = (k: string, o: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) => parseYmd(k).toLocaleDateString("en-GB", o);

async function setStatus(t: Rec, done: boolean) {
  const { patchRecord, toast, reload } = useHub.getState();
  const status = done ? "done" : "draft";
  patchRecord(t.path, { status });
  try {
    await api.setFields(t.path, { status, updated: new Date().toISOString().slice(0, 19) });
    toast(done ? `Done: ${str(t.fm, "title")}` : `Reopened: ${str(t.fm, "title")}`, "ok", { label: "Undo", run: () => void setStatus({ ...t, fm: { ...t.fm, status } }, !done) });
  } catch (e) {
    toast(errText(e), "bad");
    void reload("tasks");
  }
}

/** Add or edit one task: title, date, Work / Study. */
function TaskDialog({ date, task, section, onClose }: { date: string; task?: Rec; section: Section; onClose: () => void }) {
  const [title, setTitle] = useState(task ? str(task.fm, "title") : "");
  const [due, setDue] = useState(task ? taskDue(task) || date : date);
  const [sec, setSec] = useState<"work" | "study">(task ? (str(task.fm, "section") === "work" ? "work" : "study") : section === "work" ? "work" : "study");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      if (task) {
        await api.setFields(task.path, { title: title.trim(), due: due || null, section: sec });
      } else {
        const c = await api.createRecord("task", { title: title.trim(), section: sec });
        await api.setFields(c.path, { due: due || null });
      }
      await useHub.getState().reload("tasks");
      onClose();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={task ? "Edit task" : `New task · ${due ? nice(due, { weekday: "long", day: "numeric", month: "long" }) : "no date"}`}
      onClose={onClose}
      footer={
        <>
          {task && <Btn className="danger" icon="trash" onClick={() => { onClose(); void binRecord(task.path, str(task.fm, "title")); }}>Delete</Btn>}
          {task && <Btn icon={isDone(task) ? "refresh" : "check"} onClick={() => { onClose(); void setStatus(task, !isDone(task)); }}>{isDone(task) ? "Reopen" : "Mark done"}</Btn>}
          <span className="grow" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn primary icon="check" disabled={busy || !title.trim()} onClick={() => void go()}>{task ? "Save" : "Add task"}</Btn>
        </>
      }
    >
      <form className="col" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Field label="Task"><input className="field" value={title} onChange={(e) => { setTitle(e.target.value); setErr(""); }} placeholder="e.g. Config OMR6 tolerance keys" /></Field>
        <div className="g g2" style={{ gap: 10 }}>
          <Field label="Date"><input className="field" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
          <Field label="Section"><Seg value={sec} onChange={setSec} options={[["study", "Study"], ["work", "Work"]]} /></Field>
        </div>
        {err && <div className="small" style={{ color: "var(--bad)" }}>{err}</div>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function TaskLine({ t, onEdit, showDate }: { t: Rec; onEdit: (t: Rec) => void; showDate?: boolean }) {
  const done = isDone(t);
  const work = str(t.fm, "section") === "work";
  const due = taskDue(t);
  const today = ymd(new Date());
  const items = (): MenuItem[] => [
    { label: done ? "Reopen" : "Mark done", icon: done ? "refresh" : "check", run: () => void setStatus(t, !done) },
    { label: "Edit…", icon: "edit", run: () => onEdit(t) },
    { label: "Open details", icon: "arrow", run: () => useHub.getState().open(recordView(t), "background") },
    { divider: true },
    { label: "Delete", icon: "trash", danger: true, run: () => void binRecord(t.path, str(t.fm, "title")) },
  ];
  return (
    <div className={`tline ${done ? "done" : ""}`} onContextMenu={(e) => { e.preventDefault(); useHub.getState().showMenu(e.clientX, e.clientY, items(), str(t.fm, "title")); }}>
      <button className={`cb ${done ? "on" : ""}`} aria-label={done ? "Reopen task" : "Mark task done"} aria-pressed={done} onClick={() => void setStatus(t, !done)}>{done ? "✓" : ""}</button>
      <button className="tl-title plain" onClick={() => onEdit(t)}>{str(t.fm, "title")}</button>
      {showDate && due && <span className="tiny" style={{ color: !done && due < today ? "var(--bad)" : "var(--muted)" }}>{due === today ? "today" : nice(due)}</span>}
      <Chip tone={work ? "warn" : "acc"}>{work ? "Work" : "Study"}</Chip>
    </div>
  );
}

export function Tasks() {
  const all = useHub((s) => s.data.tasks);
  const ensure = useHub((s) => s.ensure);
  const stats = useStats();
  const [sec, setSec] = useState<Section>("all");
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const today = ymd(new Date());
  const [picked, setPicked] = useState(today);
  const [dlg, setDlg] = useState<{ date: string; task?: Rec } | null>(null);
  useEffect(() => ensure("tasks", "exams"), [ensure]);

  const tasks = all.filter((t) => sec === "all" || str(t.fm, "section") === sec);
  const byDay = useMemo(() => {
    const m = new Map<string, Rec[]>();
    for (const t of tasks) {
      const k = taskDue(t).slice(0, 10);
      if (!k) continue;
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    for (const l of m.values()) l.sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || str(a.fm, "title").localeCompare(str(b.fm, "title")));
    return m;
  }, [tasks]);
  const start = startOfWeek(month);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const dayTasks = byDay.get(picked) ?? [];
  const open = tasks.filter((t) => !isDone(t)).sort((a, b) => (taskDue(a) || "9999").localeCompare(taskDue(b) || "9999"));
  const overdue = open.filter((t) => taskDue(t) && taskDue(t) < today).length;
  const examDay = stats.exam.date;
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const edit = (t: Rec) => setDlg({ date: taskDue(t) || picked, task: t });

  return (
    <>
      <PageHead crumbs={["Tasks & calendar"]} title="Calendar">
        <Seg value={sec} onChange={setSec} label="Section" options={[["all", "All"], ["work", "Work"], ["study", "Study"]]} />
        <Btn primary icon="plus" onClick={() => setDlg({ date: picked })}>New task</Btn>
      </PageHead>
      <GradTiles tiles={[
        { label: "Today", value: (byDay.get(today) ?? []).filter((t) => !isDone(t)).length, sub: `${(byDay.get(today) ?? []).filter(isDone).length} done today`, icon: "cal", g: 1 },
        { label: "Open tasks", value: open.length, sub: `${open.filter((t) => str(t.fm, "section") === "work").length} Work · ${open.filter((t) => str(t.fm, "section") !== "work").length} Study`, icon: "check", g: 0 },
        { label: "Overdue", value: overdue, sub: overdue ? "tick them off or move the date" : "nothing overdue", icon: "warn", g: overdue ? 2 : 3 },
        { label: "Done this month", value: tasks.filter((t) => isDone(t) && taskDue(t).slice(0, 7) === ymd(month).slice(0, 7)).length, sub: month.toLocaleDateString("en-GB", { month: "long" }), icon: "star", g: 4 },
      ]} />
      <div className="g" style={{ gridTemplateColumns: "minmax(0,1fr) 320px", alignItems: "start" }}>
        <div className="card rise">
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
            <div className="row">
              <button className="iconbtn" aria-label="Previous month" onClick={() => shift(-1)}><Icon name="back" /></button>
              <button className="iconbtn" aria-label="Next month" onClick={() => shift(1)}><Icon name="chev" /></button>
              <h3 style={{ margin: 0 }}>{month.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h3>
            </div>
            <Btn small onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setPicked(today); }}>Today</Btn>
          </div>
          <div className="month">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="mhd">{d}</div>)}
            {cells.map((d) => {
              const k = ymd(d);
              const items = byDay.get(k) ?? [];
              return (
                <div
                  key={k}
                  role="button"
                  tabIndex={0}
                  aria-label={`${nice(k, { weekday: "long", day: "numeric", month: "long" })}, ${items.length} task${items.length === 1 ? "" : "s"}. Double-click to add a task.`}
                  className={`mcell ${d.getDay() === 0 || d.getDay() === 6 ? "wkend" : ""} ${d.getMonth() !== month.getMonth() ? "out" : ""} ${k === today ? "today" : ""} ${k === picked ? "picked" : ""}`}
                  onClick={() => setPicked(k)}
                  onDoubleClick={() => setDlg({ date: k })}
                  onKeyDown={(e) => { if (e.key === "Enter") setDlg({ date: k }); }}
                >
                  <span className="mnum">
                    <span className="mday">{d.getDate()}</span>
                    {examDay === k && <i className="edot" title="Exam day" />}
                    <button className="madd plain" aria-label={`Add task on ${k}`} title="Add task" onClick={(e) => { e.stopPropagation(); setPicked(k); setDlg({ date: k }); }}><Icon name="plus" /></button>
                  </span>
                  {items.slice(0, 3).map((t) => (
                    <span key={t.path} className={`mev ${isDone(t) ? "done" : ""}`} style={{ background: str(t.fm, "section") === "work" ? WORK : "var(--accent)" }} title={str(t.fm, "title")} onClick={(e) => { e.stopPropagation(); setPicked(k); edit(t); }}>
                      {isDone(t) ? "✓ " : ""}{str(t.fm, "title")}
                    </span>
                  ))}
                  {items.length > 3 && <span className="tiny muted">+{items.length - 3} more</span>}
                </div>
              );
            })}
          </div>
          <div className="tiny muted" style={{ marginTop: 8 }}>Click a day to see its tasks. Press + on a day (or double-click it) to add a task. Right-click a task for more.</div>
        </div>
        <div className="col" style={{ gap: 14 }}>
          <div className="card rise">
            <div className="sidehead" style={{ background: grad(1) }}>
              <h3 style={{ margin: 0 }}>{picked === today ? "Today" : nice(picked, { weekday: "long", day: "numeric", month: "short" })}</h3>
              <Btn small icon="plus" onClick={() => setDlg({ date: picked })}>Add</Btn>
            </div>
            <div style={{ marginTop: 8 }}>
              {dayTasks.map((t) => <TaskLine key={t.path} t={t} onEdit={edit} />)}
              {dayTasks.length === 0 && <div className="small muted" style={{ padding: "6px 0" }}>Nothing planned. Press Add to plan a task for this day.</div>}
            </div>
          </div>
          <div className="card rise">
            <div className="sidehead" style={{ background: grad(0) }}>
              <h3 style={{ margin: 0 }}>Open tasks</h3>
              <div className="row" style={{ gap: 6 }}>{overdue > 0 && <Chip tone="bad">{overdue} overdue</Chip>}<Chip>{open.length}</Chip></div>
            </div>
            <div style={{ marginTop: 8, maxHeight: 420, overflow: "auto" }}>
              {open.map((t) => <TaskLine key={t.path} t={t} onEdit={edit} showDate />)}
              {open.length === 0 && <div className="small muted" style={{ padding: "6px 0" }}>All done.</div>}
            </div>
          </div>
        </div>
      </div>
      {dlg && <TaskDialog date={dlg.date} task={dlg.task} section={sec} onClose={() => setDlg(null)} />}
    </>
  );
}
