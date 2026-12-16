// Exam syllabus tree (spec 9.4): areas > objectives (Markdown checkboxes),
// tick, rate confidence, see linked chapters, filters, roll-up progress.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { str, unwiki } from "../../lib/fm";
import { addObjective, flatten, setConfidence, toggleObjective, type Objective } from "../../lib/md";
import { weightLabel } from "../../lib/progress";
import { useHub, type View } from "../../store/hub";
import { Icon } from "../../app/icons";
import { areaProgress, useStats } from "../../app/stats";
import { Bar, Btn, Card, Chip, Empty, errText, Loading, PageHead, Seg, Stars, useOpener } from "../../app/ui";
import type { Rec } from "../../lib/records";

type Filter = "all" | "low" | "todo";

function ObjRow({ o, area, filter }: { o: Objective; area: Rec; filter: Filter }) {
  const chapters = useHub((s) => s.data.chapters);
  const opener = useOpener();
  const [open, setOpen] = useState(true);
  const patchRecord = useHub((s) => s.patchRecord);
  const toast = useHub((s) => s.toast);

  const save = async (body: string) => {
    patchRecord(area.path, {}, body);
    try {
      const r = await api.saveBody(area.path, body, area.hash);
      patchRecord(area.path, {}, body, r.hash);
      if (r.conflict_copy) toast("This area changed elsewhere; your edit is in a conflict copy", "info");
    } catch (e) {
      toast(errText(e), "bad");
      void useHub.getState().reload("exams");
    }
  };

  const visible = (x: Objective): boolean =>
    filter === "all" || (filter === "low" ? x.confidence > 0 && x.confidence <= 2 : !x.done) || x.children.some(visible);
  if (!visible(o)) return null;

  return (
    <>
      <div className="node">
        {o.children.length ? (
          <button className="tt-caret plain" style={{ transform: open ? "rotate(90deg)" : undefined }} aria-label={open ? "Collapse" : "Expand"} onClick={() => setOpen(!open)}><Icon name="chev" /></button>
        ) : (
          <span style={{ width: 22 }} />
        )}
        <button className={`cb ${o.done ? "on" : ""}`} aria-label={o.done ? "Untick objective" : "Tick objective"} aria-pressed={o.done} onClick={() => void save(toggleObjective(area.body, o.line, !o.done))}>
          {o.done ? "✓" : ""}
        </button>
        <span className={`small grow ${o.done ? "" : ""}`}>{o.text}</span>
        {o.links.map((l) => {
          const c = chapters.find((x) => x.title.toLowerCase() === unwiki(l).toLowerCase());
          const v: View | null = c ? { kind: "chapter", path: c.path, title: c.title, topic: c.topic, dir: c.dir } : null;
          return v ? (
            <button key={l} className="chip acc clickable" onClick={opener.click(v)}><Icon name="note" />{c!.title}</button>
          ) : (
            <span key={l} className="chip" title="No chapter with this title yet">{unwiki(l)}</span>
          );
        })}
        {!o.links.length && !o.children.length && <span className="chip">no chapter yet</span>}
        <Stars value={o.confidence} onChange={(n) => void save(setConfidence(area.body, o.line, n))} />
      </div>
      {open && o.children.length > 0 && (
        <div className="kids">
          {o.children.map((c) => <ObjRow key={c.line} o={c} area={area} filter={filter} />)}
        </div>
      )}
    </>
  );
}

function AreaNode({ area, filter, expandAll, index }: { area: Rec; filter: Filter; expandAll: number; index: number }) {
  const p = areaProgress(area);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState("");
  const patchRecord = useHub((s) => s.patchRecord);
  const toast = useHub((s) => s.toast);
  useEffect(() => {
    if (expandAll) setOpen(expandAll > 0);
  }, [expandAll]);
  const add = async () => {
    if (!adding.trim()) return;
    const body = addObjective(area.body, adding);
    setAdding("");
    patchRecord(area.path, {}, body);
    try {
      const r = await api.saveBody(area.path, body, area.hash);
      patchRecord(area.path, {}, body, r.hash);
    } catch (e) {
      toast(errText(e), "bad");
    }
  };
  return (
    <>
      <div className="node area" onClick={() => setOpen(!open)} style={{ cursor: "pointer" }}>
        <span className="tt-caret plain" style={{ transform: open ? "rotate(90deg)" : undefined }}><Icon name="chev" /></span>
        <span className="tiny muted">{String(index + 1).padStart(2, "0")}</span>
        <span className="grow" style={{ fontWeight: 600 }}>{str(area.fm, "area")}</span>
        {area.fm.weight_pct !== undefined && <Chip>{weightLabel(area.fm.weight_pct)}</Chip>}
        <Bar value={p.pct} style={{ width: 90 }} i={index} />
        <span className="small muted" style={{ width: 36, textAlign: "right" }}>{p.pct}%</span>
      </div>
      {open && (
        <div className="kids">
          {p.objectives.map((o) => <ObjRow key={o.line} o={o} area={area} filter={filter} />)}
          {p.objectives.length === 0 && <div className="small muted" style={{ padding: "6px 10px" }}>No objectives yet. Add the ones from SAP's exam page.</div>}
          <form className="row" style={{ padding: "6px 10px" }} onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <input className="field slim grow" placeholder="Add an objective, e.g. Maintain source list (ME01)" aria-label="New objective" value={adding} onChange={(e) => setAdding(e.target.value)} />
            <Btn small icon="plus" type="submit" disabled={!adding.trim()}>Add</Btn>
          </form>
        </div>
      )}
    </>
  );
}

export function Syllabus() {
  const s = useStats();
  const loaded = useHub((x) => x.loaded.exams);
  const ensure = useHub((x) => x.ensure);
  const [filter, setFilter] = useState<Filter>("all");
  const [expandAll, setExpandAll] = useState(0);
  useEffect(() => ensure("exams", "study"), [ensure]);
  const areas = s.exam.areas.map((a) => a.rec);
  const low = s.exam.areas.flatMap((a) => flatten(a.objectives).filter((o) => o.confidence > 0 && o.confidence <= 2).map((o) => ({ o, area: str(a.rec.fm, "area") }))).slice(0, 6);

  return (
    <>
      <PageHead crumbs={["Syllabus", s.exam.code || "Exam"]} title="Exam syllabus tree">
        <Seg value={filter} onChange={setFilter} label="Filter" options={[["all", "All"], ["low", "Low confidence"], ["todo", "Not ticked"]]} />
        <Btn icon={expandAll > 0 ? "chev" : "chevd"} onClick={() => setExpandAll(expandAll > 0 ? -Date.now() : Date.now())}>{expandAll > 0 ? "Collapse all" : "Expand all"}</Btn>
      </PageHead>
      {!loaded ? <Loading /> : areas.length === 0 ? (
        <Card><Empty icon="tree" title="No syllabus yet" text="Create an exam under Exam & goals. C_TS452 comes with its eight areas and weights." /></Card>
      ) : (
        <div className="g" style={{ gridTemplateColumns: "minmax(0,1.5fr) minmax(0,1fr)", alignItems: "start" }}>
          <div className="card tree rise" style={{ padding: 10 }}>
            <div className="node" style={{ fontWeight: 700 }}>
              <Icon name="chevd" />
              <Icon name="flag" />
              <span className="grow">{s.exam.code}{s.exam.rec && ` · ${str(s.exam.rec.fm, "name")}`}</span>
              <Chip tone="acc">{s.exam.syllabusPct}%</Chip>
            </div>
            <div className="kids">
              {areas.map((a, i) => <AreaNode key={a.path} area={a} filter={filter} expandAll={expandAll} index={i} />)}
            </div>
          </div>
          <div className="col" style={{ gap: 18 }}>
            <div className="card rise">
              <h3>Weighted readiness</h3>
              <div style={{ fontSize: 40, fontWeight: 700 }}>{s.exam.readiness}%</div>
              <div className="small muted">Σ(weight midpoint × completion) / Σ weights</div>
              <Bar value={s.exam.readiness} style={{ marginTop: 12, height: 12 }} />
              <div className="row tiny muted" style={{ justifyContent: "space-between", marginTop: 4 }}>
                <span>0</span>
                <span style={{ color: "var(--bad)" }}>cut score {s.exam.passing}%</span>
                <span>100</span>
              </div>
            </div>
            <div className="card rise">
              <h3>Lowest confidence</h3>
              {low.length === 0 && <div className="small muted">Rate objectives with ★ to see weak spots here.</div>}
              {low.map(({ o, area }) => (
                <div key={`${area}-${o.line}`} className="listrow">
                  <div className="grow" style={{ minWidth: 0 }}><div className="small trunc">{o.text}</div><div className="tiny muted">{area}</div></div>
                  <Stars value={o.confidence} />
                </div>
              ))}
            </div>
            <div className="card rise">
              <h3>Files</h3>
              <div className="fm">{areas[0]?.path.split("/").slice(0, -1).join("/")}/{"\n"}{areas.map((a) => `  ${a.path.split("/").pop()}`).join("\n")}</div>
              <div className="tiny muted" style={{ marginTop: 8 }}>Each area is a Markdown file of checkboxes. Edit them anywhere; the tree updates.</div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
