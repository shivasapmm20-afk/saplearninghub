// Daily journal (spec 9.7): today's entry, streak, 6-month heatmap, recent entries.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { day, num } from "../../lib/fm";
import { addDays, parseYmd, startOfWeek, ymd } from "../../lib/dates";
import { hours } from "../../lib/progress";
import { useHub } from "../../store/hub";
import { Icon } from "../../app/icons";
import { useStats } from "../../app/stats";
import { binRecord, Btn, Card, Chip, Empty, errText, InlineInput, Loading, PageHead, Stars } from "../../app/ui";
import { SectionEditor } from "../records/SectionEditor";
import { SaveBadge } from "../records/RecordPage";
import { useRecord } from "../records/useRecord";

function Entry({ path }: { path: string }) {
  const { doc, save, setBody, setFields } = useRecord(path);
  if (!doc) return <Loading />;
  return (
    <div className="card editor rise" style={{ padding: "24px 30px" }}>
      <div className="row wrap" style={{ gap: 22, marginBottom: 6 }}>
        <div>
          <div className="tiny muted">Minutes</div>
          <InlineInput className="field slim" type="number" label="Minutes" value={String(num(doc.fm, "minutes"))} onCommit={(v) => void setFields({ minutes: Number(v || 0) })} style={{ width: 90 }} />
        </div>
        <div>
          <div className="tiny muted">Mood</div>
          <Stars value={num(doc.fm, "mood")} onChange={(n) => void setFields({ mood: n })} size={18} />
        </div>
        <div className="grow">
          <div className="tiny muted">Studied (chapters or topics, comma separated)</div>
          <InlineInput className="field slim" label="Studied" value={(Array.isArray(doc.fm.studied) ? doc.fm.studied : []).map(String).join(", ")} onCommit={(v) => void setFields({ studied: v.split(",").map((x) => x.trim()).filter(Boolean) })} />
        </div>
        <SaveBadge state={save} />
      </div>
      <SectionEditor body={doc.body} onChange={setBody} placeholders={{ "What I studied": "Chapters, t-codes, notes you went through…", "What clicked": "What finally made sense…", "What confused me": "Open questions to revisit…", Tomorrow: "The plan for tomorrow…" }} />
      <div className="tiny muted" style={{ marginTop: 10 }}>Study task timers add to Minutes automatically. Streak counts days with minutes above zero.</div>
    </div>
  );
}

export function Journal() {
  const journal = useHub((s) => s.data.journal);
  const loaded = useHub((s) => s.loaded.journal);
  const ensure = useHub((s) => s.ensure);
  const reload = useHub((s) => s.reload);
  const toast = useHub((s) => s.toast);
  const stats = useStats();
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => ensure("journal"), [ensure]);

  const sorted = [...journal].sort((a, b) => (day(b.fm, "date") || b.path).localeCompare(day(a.fm, "date") || a.path));
  const today = ymd(new Date());
  const current = sel ?? sorted.find((j) => day(j.fm, "date") === today)?.path ?? null;
  const cur = journal.find((j) => j.path === current);

  const openToday = async () => {
    try {
      const c = await api.createRecord("journal_today");
      await reload("journal");
      setSel(c.path);
    } catch (e) {
      toast(errText(e), "bad");
    }
  };

  // heatmap: 26 weeks of columns, Monday on top
  const byDay = new Map(journal.map((j) => [day(j.fm, "date"), num(j.fm, "minutes")]));
  const start = addDays(startOfWeek(new Date()), -25 * 7);
  const cells = Array.from({ length: 26 * 7 }, (_, i) => {
    const d = addDays(start, i);
    const k = ymd(d);
    const m = byDay.get(k) ?? 0;
    return { k, m, future: k > today };
  });
  const level = (m: number) => (m <= 0 ? 0 : m < 30 ? 1 : m < 60 ? 2 : m < 120 ? 3 : 4);
  const curDate = cur ? day(cur.fm, "date") : today;

  return (
    <>
      <PageHead crumbs={["Journal", curDate.slice(0, 4), `${curDate}.md`]} title={parseYmd(curDate).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}>
        <Chip tone="ok" icon="fire">{stats.journal.streak}-day streak</Chip>
        {current && <Btn icon="trash" onClick={() => { const p = current; setSel(null); void binRecord(p, `journal ${curDate}`); }}>Delete entry</Btn>}
        <Btn primary icon="pen" onClick={openToday}>Today</Btn>
      </PageHead>
      <div className="g" style={{ gridTemplateColumns: "minmax(0,1fr) 340px", alignItems: "start" }}>
        {!loaded ? <Loading /> : current ? (
          <Entry key={current} path={current} />
        ) : (
          <Card><Empty icon="pen" title="Write today's entry" text="A few lines a day: what you studied, what clicked, what confused you, and tomorrow's plan." action={<Btn primary icon="pen" onClick={openToday}>Start today's entry</Btn>} /></Card>
        )}
        <div className="col" style={{ gap: 14 }}>
          <Card title="Last 6 months">
            <div className="heat" role="img" aria-label="Study minutes per day, last 6 months">
              {cells.map((c) => (
                <i key={c.k} title={`${c.k} · ${c.m} min`} className={`h${level(c.m)} ${c.future ? "fut" : ""}`} onClick={() => { const j = journal.find((x) => day(x.fm, "date") === c.k); if (j) setSel(j.path); }} />
              ))}
            </div>
            <div className="row tiny muted" style={{ marginTop: 8, gap: 4 }}>Less {[0, 1, 2, 3, 4].map((l) => <i key={l} className={`hk h${l}`} />)} More</div>
          </Card>
          <Card title="This week"><div style={{ fontSize: 28, fontWeight: 700 }}>{hours(stats.journal.weekTotal)}</div><div className="small muted">{stats.journal.streak} day streak · {journal.filter((j) => num(j.fm, "minutes") > 0).length} days logged</div></Card>
          <Card title="Recent entries">
            {sorted.slice(0, 8).map((j) => (
              <div key={j.path} className={`listrow ${j.path === current ? "sel" : ""}`} style={{ cursor: "pointer" }} onClick={() => setSel(j.path)} onContextMenu={(e) => { e.preventDefault(); useHub.getState().showMenu(e.clientX, e.clientY, [{ label: "Open", icon: "arrow", run: () => setSel(j.path) }, { divider: true }, { label: "Move to bin", icon: "trash", danger: true, run: () => { if (j.path === current) setSel(null); void binRecord(j.path, `journal ${day(j.fm, "date")}`); } }], day(j.fm, "date")); }}>
                <Icon name="pen" />
                <span className="small grow">{parseYmd(day(j.fm, "date") || today).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</span>
                <span className="tiny muted">{hours(num(j.fm, "minutes"))}</span>
              </div>
            ))}
            {sorted.length === 0 && <div className="small muted">No entries yet.</div>}
          </Card>
        </div>
      </div>
    </>
  );
}
