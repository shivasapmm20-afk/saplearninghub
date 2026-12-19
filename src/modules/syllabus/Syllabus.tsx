// Exam syllabus tree (spec 9.4): areas > objectives (Markdown checkboxes),
// tick, rate confidence, see linked chapters, filters, roll-up progress.
// Everything is manageable here: create / rename / delete a syllabus (exam),
// its areas and its objectives, with Undo on every delete.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import { num, str, unwiki } from "../../lib/fm";
import { addChildObjective, addObjective, deleteObjective, editObjective, flatten, moveObjective, setConfidence, toggleObjective, type Objective } from "../../lib/md";
import { readiness, weightLabel } from "../../lib/progress";
import { useHub, type MenuItem, type View } from "../../store/hub";
import { Icon } from "../../app/icons";
import { areaProgress, examCode, useStats } from "../../app/stats";
import { Bar, binRecord, Btn, Card, Chip, Empty, errText, Field, Loading, Modal, PageHead, Seg, Stars, useOpener } from "../../app/ui";
import type { Rec } from "../../lib/records";
import { GradTiles, SOLID } from "../../app/Colour";

type Filter = "all" | "low" | "todo";

// ------------------------------------------------------------------ dialogs

interface DlgField { key: string; label: string; value?: string; placeholder?: string; hint?: string }
interface Dlg { title: string; fields?: DlgField[]; text?: ReactNode; ok: string; danger?: boolean; run: (v: Record<string, string>) => Promise<void> | void }

function DialogHost({ d, onClose }: { d: Dlg; onClose: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries((d.fields ?? []).map((f) => [f.key, f.value ?? ""])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const first = d.fields?.[0]?.key;
  const go = async () => {
    if (first && !vals[first]?.trim()) return setErr(`${d.fields![0].label} is needed`);
    setBusy(true);
    setErr("");
    try {
      await d.run(vals);
      onClose();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const close = () => !busy && onClose();
  return (
    <Modal
      title={d.title}
      onClose={close}
      footer={
        <>
          <Btn onClick={close} disabled={busy}>Cancel</Btn>
          <Btn primary={!d.danger} className={d.danger ? "danger" : ""} icon={d.danger ? "trash" : "check"} disabled={busy} onClick={() => void go()}>{busy ? "Working…" : d.ok}</Btn>
        </>
      }
    >
      <form className="col" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        {d.text && <div className="small">{d.text}</div>}
        {(d.fields ?? []).map((f, i) => (
          <Field key={f.key} label={f.label} hint={f.hint}>
            <input className="field" autoFocus={i === 0} placeholder={f.placeholder} value={vals[f.key] ?? ""} onChange={(e) => { setVals({ ...vals, [f.key]: e.target.value }); setErr(""); }} onFocus={(e) => i === 0 && e.currentTarget.select()} />
          </Field>
        ))}
        {err && <div className="small" style={{ color: "var(--bad)" }}>{err}</div>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ saving

async function saveArea(path: string, body: string, undoBody?: string, what?: string) {
  const { patchRecord, toast, reload, data } = useHub.getState();
  const rec = data.syllabus.find((a) => a.path === path);
  patchRecord(path, {}, body);
  try {
    const r = await api.saveBody(path, body, rec?.hash);
    patchRecord(path, {}, body, r.hash);
    if (r.conflict_copy) toast("This area changed elsewhere; your edit is in a conflict copy", "info");
    if (undoBody !== undefined) toast(what ?? "Done", "ok", { label: "Undo", run: () => void saveArea(path, undoBody) });
  } catch (e) {
    toast(errText(e), "bad");
    void reload("exams");
  }
}

function moreBtn(label: string, items: () => MenuItem[], title: string) {
  return (
    <button
      type="button"
      className="iconbtn rowmore"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        const r = e.currentTarget.getBoundingClientRect();
        useHub.getState().showMenu(r.left, r.bottom + 4, items(), title);
      }}
    >
      <Icon name="more" />
    </button>
  );
}

// ------------------------------------------------------------------ objective row

function ObjRow({ o, area, filter, dialog }: { o: Objective; area: Rec; filter: Filter; dialog: (d: Dlg) => void }) {
  const chapters = useHub((s) => s.data.chapters);
  const opener = useOpener();
  const [open, setOpen] = useState(true);

  const visible = (x: Objective): boolean =>
    filter === "all" || (filter === "low" ? x.confidence > 0 && x.confidence <= 2 : !x.done) || x.children.some(visible);
  if (!visible(o)) return null;

  const items = (): MenuItem[] => [
    { label: "Edit text…", icon: "edit", run: () => dialog({ title: "Edit objective", ok: "Save", fields: [{ key: "t", label: "Objective", value: o.text }], run: (v) => saveArea(area.path, editObjective(area.body, o.line, v.t)) }) },
    { label: "Add sub-objective…", icon: "plus", run: () => dialog({ title: `Add under “${o.text}”`, ok: "Add", fields: [{ key: "t", label: "Sub-objective", placeholder: "e.g. GR/IR clearing (MR11)" }], run: (v) => { setOpen(true); return saveArea(area.path, addChildObjective(area.body, o.line, v.t)); } }) },
    { label: "Move up", icon: "chev", run: () => void saveArea(area.path, moveObjective(area.body, o.line, -1)) },
    { label: "Move down", icon: "chevd", run: () => void saveArea(area.path, moveObjective(area.body, o.line, 1)) },
    { divider: true },
    { label: o.children.length ? "Delete with sub-objectives" : "Delete", icon: "trash", danger: true, run: () => void saveArea(area.path, deleteObjective(area.body, o.line), area.body, `Deleted “${o.text}”`) },
  ];

  return (
    <>
      <div className="node" onContextMenu={(e) => { e.preventDefault(); useHub.getState().showMenu(e.clientX, e.clientY, items(), o.text); }}>
        {o.children.length ? (
          <button className="tt-caret plain" style={{ transform: open ? "rotate(90deg)" : undefined }} aria-label={open ? "Collapse" : "Expand"} onClick={() => setOpen(!open)}><Icon name="chev" /></button>
        ) : (
          <span style={{ width: 22 }} />
        )}
        <button className={`cb ${o.done ? "on" : ""}`} aria-label={o.done ? "Untick objective" : "Tick objective"} aria-pressed={o.done} onClick={() => void saveArea(area.path, toggleObjective(area.body, o.line, !o.done))}>
          {o.done ? "✓" : ""}
        </button>
        <span className="small grow" onDoubleClick={() => items()[0].run?.()}>{o.text}</span>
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
        <Stars value={o.confidence} onChange={(n) => void saveArea(area.path, setConfidence(area.body, o.line, n))} />
        {moreBtn("Objective options", items, o.text)}
      </div>
      {open && o.children.length > 0 && (
        <div className="kids">
          {o.children.map((c) => <ObjRow key={c.line} o={c} area={area} filter={filter} dialog={dialog} />)}
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ area row

function AreaNode({ area, filter, expandAll, index, count, onMove, dialog }: { area: Rec; filter: Filter; expandAll: number; index: number; count: number; onMove: (dir: -1 | 1) => void; dialog: (d: Dlg) => void }) {
  const p = areaProgress(area);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState("");
  const reload = useHub((s) => s.reload);
  const name = str(area.fm, "area") || "Untitled area";
  useEffect(() => {
    if (expandAll) setOpen(expandAll > 0);
  }, [expandAll]);
  const add = async () => {
    if (!adding.trim()) return;
    const body = addObjective(area.body, adding);
    setAdding("");
    await saveArea(area.path, body);
  };
  const items = (): MenuItem[] => [
    {
      label: "Rename / weight…", icon: "edit",
      run: () => dialog({
        title: "Edit area", ok: "Save",
        fields: [{ key: "area", label: "Area name", value: name }, { key: "w", label: "Exam weight %", value: String(area.fm.weight_pct ?? ""), placeholder: "e.g. 11-20 or <=10", hint: "As on SAP's exam page. Used for the weighted readiness." }],
        run: async (v) => { await api.setFields(area.path, { area: v.area.trim(), weight_pct: v.w.trim() }); await reload("exams"); },
      }),
    },
    { label: "Add objective", icon: "plus", run: () => setOpen(true) },
    ...(index > 0 ? [{ label: "Move up", icon: "chev" as const, run: () => onMove(-1) }] : []),
    ...(index < count - 1 ? [{ label: "Move down", icon: "chevd" as const, run: () => onMove(1) }] : []),
    { label: "Show in folder", icon: "folder", run: () => void api.revealInExplorer(area.path) },
    { divider: true },
    {
      label: "Move area to bin…", icon: "trash", danger: true,
      run: () => dialog({ title: `Move “${name}” to the bin?`, ok: "Move to bin", danger: true, text: `The area and its ${p.total} objective${p.total === 1 ? "" : "s"} go to the bin. Undo brings them back, or later from Settings > Sync > Bin.`, run: () => binRecord(area.path, name) }),
    },
  ];
  return (
    <>
      <div className="node area" style={{ ["--c" as string]: SOLID[index % SOLID.length], cursor: "pointer" }} onClick={() => setOpen(!open)} onContextMenu={(e) => { e.preventDefault(); useHub.getState().showMenu(e.clientX, e.clientY, items(), name); }}>
        <span className="tt-caret plain" style={{ transform: open ? "rotate(90deg)" : undefined }}><Icon name="chev" /></span>
        <span className="anum">{String(index + 1).padStart(2, "0")}</span>
        <span className="grow" style={{ fontWeight: 600 }}>{name}</span>
        {area.fm.weight_pct !== undefined && String(area.fm.weight_pct) !== "" && <Chip>{weightLabel(area.fm.weight_pct)}</Chip>}
        <Bar value={p.pct} style={{ width: 90 }} i={index} />
        <span className="small muted" style={{ width: 36, textAlign: "right" }}>{p.pct}%</span>
        {moreBtn("Area options", items, name)}
      </div>
      {open && (
        <div className="kids" style={{ ["--c" as string]: SOLID[index % SOLID.length] }}>
          {p.objectives.map((o) => <ObjRow key={o.line} o={o} area={area} filter={filter} dialog={dialog} />)}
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

// ------------------------------------------------------------------ page

const dirOf = (p: string) => p.split("/").slice(0, -1).join("/");

export function Syllabus() {
  const s = useStats();
  const loaded = useHub((x) => x.loaded.exams);
  const ensure = useHub((x) => x.ensure);
  const reload = useHub((x) => x.reload);
  const toast = useHub((x) => x.toast);
  const exams = useHub((x) => x.data.exams);
  const syllabus = useHub((x) => x.data.syllabus);
  const target = useHub((x) => str(x.settings.profile, "target_exam"));
  const updateSettings = useHub((x) => x.updateSettings);
  const [filter, setFilter] = useState<Filter>("all");
  const [expandAll, setExpandAll] = useState(0);
  const [dlg, setDlg] = useState<Dlg | null>(null);
  useEffect(() => ensure("exams", "study"), [ensure]);

  // the selected exam is the target exam (shared with the Exam overview)
  const setSel = (c: string) => void updateSettings("profile", { target_exam: c });
  const exam = exams.find((e) => examCode(e).toLowerCase() === s.exam.code.toLowerCase()) ?? exams[0] ?? null;
  const code = exam ? examCode(exam) : "";
  const areas = useMemo(
    () => syllabus.filter((a) => str(a.fm, "exam").toLowerCase() === code.toLowerCase()).sort((a, b) => Number(a.fm.order ?? 0) - Number(b.fm.order ?? 0)),
    [syllabus, code],
  );
  const prog = areas.map((a) => ({ rec: a, ...areaProgress(a) }));
  const done = prog.reduce((n, p) => n + p.done, 0);
  const total = prog.reduce((n, p) => n + p.total, 0);
  const pct = total ? Math.round((done / total) * 100) : 0;
  const ready = Math.round(readiness(prog.map((p) => ({ weight: p.rec.fm.weight_pct, done: p.done, total: p.total }))) * 100);
  const passing = exam ? num(exam.fm, "passing_score", 76) : 76;
  const low = prog.flatMap((a) => flatten(a.objectives).filter((o) => o.confidence > 0 && o.confidence <= 2).map((o) => ({ o, area: str(a.rec.fm, "area") }))).slice(0, 6);

  const newSyllabus = () =>
    setDlg({
      title: "New exam", ok: "Create",
      text: "Each exam has its own syllabus. Add its areas and objectives next.",
      fields: [
        { key: "code", label: "Exam code", placeholder: "e.g. C_TS450 or C_S4CPR" },
        { key: "name", label: "Exam name", placeholder: "e.g. SAP Certified - S/4HANA Sourcing and Procurement" },
        { key: "pass", label: "Cut score %", value: "70" },
      ],
      run: async (v) => {
        await api.createRecord("exam", { code: v.code.trim(), name: v.name.trim() || v.code.trim(), passing_score: Number(v.pass) || 70 });
        await reload("exams");
        setSel(v.code.trim());
        toast(`Exam ${v.code.trim()} created. Add its first syllabus area.`, "ok");
      },
    });

  const addArea = () =>
    exam && setDlg({
      title: `Add an area to ${code}`, ok: "Add area",
      fields: [
        { key: "area", label: "Area name", placeholder: "e.g. Inventory Management" },
        { key: "w", label: "Exam weight %", placeholder: "e.g. 11-20 or <=10", hint: "Optional. Used for the weighted readiness." },
      ],
      run: async (v) => {
        const order = areas.reduce((m, a) => Math.max(m, Number(a.fm.order ?? 0)), 0) + 1;
        await api.createRecord("syllabus_area", { exam_dir: dirOf(exam.path), exam: code, area: v.area.trim(), weight_pct: v.w.trim(), order });
        await reload("exams");
      },
    });

  const moveArea = async (i: number, dir: -1 | 1) => {
    const list = [...areas];
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    try {
      await Promise.all(list.map((a, k) => (Number(a.fm.order ?? 0) !== k + 1 ? api.setFields(a.path, { order: k + 1 }) : null)));
    } catch (e) {
      toast(errText(e), "bad");
    }
    await reload("exams");
  };

  const syllabusItems = (): MenuItem[] => !exam ? [] : [
    {
      label: "Rename exam…", icon: "edit",
      run: () => setDlg({
        title: "Rename exam", ok: "Save",
        fields: [{ key: "code", label: "Exam code", value: code }, { key: "name", label: "Exam name", value: str(exam.fm, "name") }],
        run: async (v) => {
          const nc = v.code.trim();
          await api.setFields(exam.path, { code: nc, name: v.name.trim() });
          if (nc !== code) {
            await Promise.all(areas.map((a) => api.setFields(a.path, { exam: nc })));
            if (target.toLowerCase() === code.toLowerCase()) await updateSettings("profile", { target_exam: nc });
          }
          await reload("exams");
          setSel(nc);
        },
      }),
    },
    { label: "Add area…", icon: "plus", run: addArea },
    { label: "Show in folder", icon: "folder", run: () => void api.revealInExplorer(dirOf(exam.path)) },
    { divider: true },
    {
      label: "Move exam to bin…", icon: "trash", danger: true,
      run: () => setDlg({
        title: `Move ${code} to the bin?`, ok: "Move to bin", danger: true,
        text: `The exam ${code} and its ${areas.length} area${areas.length === 1 ? "" : "s"} go to the bin together. Undo brings them back, or later from Settings > Sync > Bin.`,
        run: async () => { await binRecord(dirOf(exam.path), code); const rest = exams.find((e) => e.path !== exam.path); if (rest) setSel(examCode(rest)); },
      }),
    },
  ];

  return (
    <>
      <PageHead crumbs={["Exam & syllabus", code || "Exam"]} title="Syllabus tree">
        {exams.length > 1 && (
          <select className="field slim" aria-label="Exam" value={code} onChange={(e) => setSel(e.target.value)} style={{ width: "auto" }}>
            {exams.map((e) => <option key={e.path} value={examCode(e)}>{examCode(e)}</option>)}
          </select>
        )}
        <Seg value={filter} onChange={setFilter} label="Filter" options={[["all", "All"], ["low", "Low confidence"], ["todo", "Not ticked"]]} />
        <Btn icon={expandAll > 0 ? "chev" : "chevd"} onClick={() => setExpandAll(expandAll > 0 ? -Date.now() : Date.now())}>{expandAll > 0 ? "Collapse all" : "Expand all"}</Btn>
        <Btn primary icon="plus" onClick={newSyllabus}>New exam</Btn>
      </PageHead>
      {!loaded ? <Loading /> : !exam ? (
        <Card><Empty icon="tree" title="No exam yet" text="Create your exam, then add its syllabus areas and objectives." action={<Btn primary icon="plus" onClick={newSyllabus}>New exam</Btn>} /></Card>
      ) : (
        <>
        <GradTiles tiles={[
          { label: "Days to exam", value: s.exam.daysLeft ?? "—", sub: s.exam.date ? `${code} · ${s.exam.date}` : "set the date in the exam view", icon: "clock", g: 1 },
          { label: "Syllabus done", value: `${pct}%`, sub: `${done} of ${total} objectives ticked`, icon: "tree", g: 0 },
          { label: "Weighted readiness", value: `${ready}%`, sub: `cut score ${passing}%`, icon: "target", g: ready >= passing ? 3 : 2 },
          { label: "Areas", value: areas.length, sub: low.length ? `${low.length} weak objective${low.length === 1 ? "" : "s"} (★1-2)` : "no weak spots rated", icon: "layers", g: 4 },
        ]} />
        <div className="g" style={{ gridTemplateColumns: "minmax(0,1.5fr) minmax(0,1fr)", alignItems: "start" }}>
          <div className="card tree rise" style={{ padding: 10 }}>
            <div className="node" style={{ fontWeight: 700 }} onContextMenu={(e) => { e.preventDefault(); useHub.getState().showMenu(e.clientX, e.clientY, syllabusItems(), code); }}>
              <Icon name="chevd" />
              <Icon name="flag" />
              <span className="grow">{code}{str(exam.fm, "name") && ` · ${str(exam.fm, "name")}`}</span>
              <Chip tone="acc">{pct}%</Chip>
              {moreBtn("Exam options", syllabusItems, code)}
            </div>
            <div className="kids">
              {areas.map((a, i) => <AreaNode key={a.path} area={a} filter={filter} expandAll={expandAll} index={i} count={areas.length} onMove={(d) => void moveArea(i, d)} dialog={setDlg} />)}
              {areas.length === 0 && <div className="small muted" style={{ padding: "8px 10px" }}>No areas yet. Add the areas from SAP's exam page, with their weights.</div>}
              <button type="button" className="node addrow" onClick={addArea}>
                <Icon name="plus" /> <span className="small">Add area</span>
              </button>
            </div>
          </div>
          <div className="col" style={{ gap: 18 }}>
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
              <h3>Manage</h3>
              <div className="small muted">Right-click any row, or use its ⋯ button, to rename, move, add under or delete it. Double-click an objective to edit its text. Every delete has Undo.</div>
              <div className="fm" style={{ marginTop: 10 }}>{dirOf(exam.path)}/syllabus/{"\n"}{areas.map((a) => `  ${a.path.split("/").pop()}`).join("\n") || "  (empty)"}</div>
            </div>
          </div>
        </div>
        </>
      )}
      {dlg && <DialogHost d={dlg} onClose={() => setDlg(null)} />}
    </>
  );
}
