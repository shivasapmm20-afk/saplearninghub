// Journal (spec 9.7, simplified on request): a plain learning log of which
// topic was learned on which day. Still one file per day
// (`06-journal/YYYY/YYYY-MM-DD.md`); topics go in `studied`, time in `minutes`.
// Older entries with written notes keep them: "Open notes" shows the full file.
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { day, num, unwiki } from "../../lib/fm";
import { addDays, parseYmd, startOfWeek, ymd } from "../../lib/dates";
import { hours } from "../../lib/progress";
import { recordView, useHub, type MenuItem } from "../../store/hub";
import { Icon } from "../../app/icons";
import { useStats } from "../../app/stats";
import { DateFilterBar, dateBounds, inRange, NO_DATE_FILTER, SortSelect, type DateFilter } from "../../app/ListTools";
import { binRecord, Btn, Card, Chip, Empty, errText, Field, Loading, Modal, PageHead } from "../../app/ui";
import type { Rec } from "../../lib/records";
import { colourFor, GradTiles } from "../../app/Colour";

const studied = (j: Rec): string[] => (Array.isArray(j.fm.studied) ? j.fm.studied.map((x) => String(x)).filter(Boolean) : []);
const dateOf = (j: Rec) => day(j.fm, "date") || j.path.split("/").pop()!.slice(0, 10);
const nice = (k: string) => parseYmd(k).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

async function logTopic(date: string, topic: string, minutes: number) {
  const { reload, data } = useHub.getState();
  const c = await api.createRecord("journal_day", { date });
  await reload("journal");
  const rec = useHub.getState().data.journal.find((j) => j.path === c.path) ?? data.journal.find((j) => j.path === c.path);
  const list = rec ? studied(rec) : [];
  const t = topic.trim();
  const next = t && !list.some((x) => unwiki(x).toLowerCase() === t.toLowerCase()) ? [...list, t] : list;
  await api.setFields(c.path, { studied: next, minutes: (rec ? num(rec.fm, "minutes") : 0) + (minutes > 0 ? minutes : 0) });
  await reload("journal");
}

async function setDay(j: Rec, fields: Record<string, unknown>) {
  const { patchRecord, reload, toast } = useHub.getState();
  patchRecord(j.path, fields);
  try {
    await api.setFields(j.path, fields);
  } catch (e) {
    toast(errText(e), "bad");
    void reload("journal");
  }
}

function LogDialog({ date, onClose, suggestions }: { date: string; onClose: () => void; suggestions: string[] }) {
  const [d, setD] = useState(date);
  const [topic, setTopic] = useState("");
  const [mins, setMins] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!topic.trim() || !d) return;
    setBusy(true);
    try {
      await logTopic(d, topic, Number(mins) || 0);
      useHub.getState().toast(`Logged “${topic.trim()}” on ${nice(d)}`, "ok");
      onClose();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Log what I learned" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary icon="check" disabled={busy || !topic.trim() || !d} onClick={() => void go()}>Log it</Btn></>}>
      <form className="col" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Field label="Topic or chapter"><input className="field" list="journal-topics" value={topic} onChange={(e) => { setTopic(e.target.value); setErr(""); }} placeholder="e.g. Release Strategy" /></Field>
        <div className="g g2" style={{ gap: 10 }}>
          <Field label="Date"><input className="field" type="date" value={d} max={ymd(new Date())} onChange={(e) => setD(e.target.value)} /></Field>
          <Field label="Minutes (optional)"><input className="field" type="number" min="0" step="5" value={mins} onChange={(e) => setMins(e.target.value)} placeholder="e.g. 45" /></Field>
        </div>
        <datalist id="journal-topics">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
        {err && <div className="small" style={{ color: "var(--bad)" }}>{err}</div>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

type Sort = "new" | "old" | "most";

export function Journal() {
  const journal = useHub((s) => s.data.journal);
  const topics = useHub((s) => s.data.topics);
  const chapters = useHub((s) => s.data.chapters);
  const loaded = useHub((s) => s.loaded.journal);
  const ensure = useHub((s) => s.ensure);
  const stats = useStats();
  const [q, setQ] = useState("");
  const [dates, setDates] = useState<DateFilter>(NO_DATE_FILTER);
  const [sort, setSort] = useState<Sort>("new");
  const [quick, setQuick] = useState("");
  const [dlg, setDlg] = useState<string | null>(null);
  useEffect(() => ensure("journal", "study"), [ensure]);
  const today = ymd(new Date());

  const suggestions = useMemo(() => [...new Set([...topics.map((t) => t.name), ...chapters.map((c) => c.title), ...journal.flatMap((j) => studied(j).map(unwiki))])].sort(), [topics, chapters, journal]);
  const bounds = dateBounds(dates);
  const rows = journal
    .filter((j) => studied(j).length > 0 || num(j.fm, "minutes") > 0)
    .filter((j) => inRange(dateOf(j), bounds))
    .filter((j) => !q.trim() || studied(j).some((s) => unwiki(s).toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => (sort === "old" ? dateOf(a).localeCompare(dateOf(b)) : sort === "most" ? num(b.fm, "minutes") - num(a.fm, "minutes") || dateOf(b).localeCompare(dateOf(a)) : dateOf(b).localeCompare(dateOf(a))));
  const topicCount = new Set(journal.flatMap((j) => studied(j).map((s) => unwiki(s).toLowerCase()))).size;

  const quickAdd = async () => {
    if (!quick.trim()) return;
    try {
      await logTopic(today, quick, 0);
      setQuick("");
    } catch (e) {
      useHub.getState().toast(errText(e), "bad");
    }
  };

  const menu = (j: Rec): MenuItem[] => [
    { label: "Add a topic to this day…", icon: "plus", run: () => setDlg(dateOf(j)) },
    { label: "Open notes", icon: "pen", run: () => useHub.getState().open(recordView(j), "background") },
    { divider: true },
    { label: "Delete this day", icon: "trash", danger: true, run: () => void binRecord(j.path, `journal ${dateOf(j)}`) },
  ];

  // heatmap: 26 weeks of columns, Monday on top
  const byDay = new Map(journal.map((j) => [dateOf(j), Math.max(num(j.fm, "minutes"), studied(j).length ? 1 : 0)]));
  const start = addDays(startOfWeek(new Date()), -25 * 7);
  const cells = Array.from({ length: 26 * 7 }, (_, i) => {
    const k = ymd(addDays(start, i));
    return { k, m: byDay.get(k) ?? 0, future: k > today };
  });
  const level = (m: number) => (m <= 0 ? 0 : m < 30 ? 1 : m < 60 ? 2 : m < 120 ? 3 : 4);

  return (
    <>
      <PageHead crumbs={["Journal"]} title="Learning log">
        <Chip tone="ok" icon="fire">{stats.journal.streak}-day streak</Chip>
        <Btn primary icon="plus" onClick={() => setDlg(today)}>Log what I learned</Btn>
      </PageHead>
      <GradTiles tiles={[
        { label: "Topics learned", value: topicCount, sub: "different topics in your log", icon: "book", g: 0 },
        { label: "This week", value: hours(stats.journal.weekTotal), sub: "time logged since Monday", icon: "clock", g: 1 },
        { label: "Streak", value: `${stats.journal.streak} d`, sub: stats.journal.streak ? "keep it going today" : "log a topic to start", icon: "fire", g: 2 },
        { label: "Days logged", value: journal.filter((j) => studied(j).length || num(j.fm, "minutes") > 0).length, sub: "since you started", icon: "cal", g: 3 },
      ]} />
      <div className="g" style={{ gridTemplateColumns: "minmax(0,1fr) 320px", alignItems: "start" }}>
        <div className="col" style={{ gap: 14 }}>
          <form className="card rise row" onSubmit={(e) => { e.preventDefault(); void quickAdd(); }}>
            <Icon name="pen" />
            <input className="field grow" list="journal-topics-quick" aria-label="Topic learned today" placeholder="What did you learn today? e.g. Quota Arrangement" value={quick} onChange={(e) => setQuick(e.target.value)} />
            <datalist id="journal-topics-quick">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
            <Btn primary icon="plus" type="submit" disabled={!quick.trim()}>Add for today</Btn>
          </form>
          <div className="card rise">
            <div className="row wrap" style={{ gap: 10, marginBottom: 10 }}>
              <input className="field slim grow" aria-label="Search topics" placeholder="Search a topic…" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 180 }} />
              <DateFilterBar value={dates} onChange={setDates} label="Date" />
              <SortSelect value={sort} onChange={setSort} options={[["new", "Newest first"], ["old", "Oldest first"], ["most", "Most time"]]} />
            </div>
            {!loaded ? <Loading /> : rows.length === 0 ? (
              <Empty icon="pen" title={journal.length ? "Nothing matches" : "No learning logged yet"} text="Type a topic above and press Add for today. Use “Log what I learned” for an earlier day." />
            ) : (
              <table className="t dense jlog">
                <thead><tr><th style={{ width: 150 }}>Date</th><th>Topics learned</th><th style={{ width: 80 }}>Time</th><th style={{ width: 40 }} /></tr></thead>
                <tbody>
                  {rows.map((j) => {
                    const k = dateOf(j);
                    return (
                      <tr key={j.path} className={k === today ? "today" : ""} onContextMenu={(e) => { e.preventDefault(); useHub.getState().showMenu(e.clientX, e.clientY, menu(j), nice(k)); }}>
                        <td><div className="small" style={{ fontWeight: k === today ? 700 : 500 }}>{k === today ? "Today" : nice(k)}</div></td>
                        <td>
                          <div className="row wrap" style={{ gap: 6 }}>
                            {studied(j).map((s) => (
                              <span key={s} className="chip jchip" style={{ ["--c" as string]: colourFor(unwiki(s)) }}>
                                {unwiki(s)}
                                <button className="plain chip-x" aria-label={`Remove ${unwiki(s)}`} title="Remove" onClick={() => { const prev = studied(j); void setDay(j, { studied: prev.filter((x) => x !== s) }).then(() => useHub.getState().toast(`Removed “${unwiki(s)}”`, "ok", { label: "Undo", run: () => void setDay(j, { studied: prev }) })); }}>×</button>
                              </span>
                            ))}
                            <button className="chip clickable" onClick={() => setDlg(k)} aria-label={`Add a topic on ${k}`}><Icon name="plus" />add</button>
                          </div>
                        </td>
                        <td>
                          <input className="field slim" type="number" min="0" step="5" aria-label={`Minutes on ${k}`} defaultValue={num(j.fm, "minutes") || ""} placeholder="min" key={`${j.path}-${num(j.fm, "minutes")}`} onBlur={(e) => { const m = Number(e.target.value) || 0; if (m !== num(j.fm, "minutes")) void setDay(j, { minutes: m }); }} style={{ width: 70 }} />
                        </td>
                        <td>
                          <button className="iconbtn" aria-label="Day options" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); useHub.getState().showMenu(r.left, r.bottom + 4, menu(j), nice(k)); }}><Icon name="more" /></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
        <div className="col" style={{ gap: 14 }}>
          <Card title="Last 6 months">
            <div className="heat" role="img" aria-label="Days with learning logged, last 6 months">
              {cells.map((c) => <i key={c.k} title={c.k} className={`h${level(c.m)} ${c.future ? "fut" : ""}`} />)}
            </div>
            <div className="row tiny muted" style={{ marginTop: 8, gap: 4 }}>Less {[0, 1, 2, 3, 4].map((l) => <i key={l} className={`hk h${l}`} />)} More</div>
          </Card>
        </div>
      </div>
      {dlg && <LogDialog date={dlg} suggestions={suggestions} onClose={() => setDlg(null)} />}
    </>
  );
}
