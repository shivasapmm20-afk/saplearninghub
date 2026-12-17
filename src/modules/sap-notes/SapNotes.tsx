// SAP Notes collector (spec 9.5): table with filters, add with duplicate check.
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { day, list, str } from "../../lib/fm";
import { shortDate } from "../../lib/dates";
import { recordView, useHub } from "../../store/hub";
import { Btn, Card, Chip, Empty, errText, Field, Loading, Modal, PageHead, rise, useOpener, useTab } from "../../app/ui";
import { Icon } from "../../app/icons";
import type { Rec } from "../../lib/records";
import { DateFilterBar, dateBounds, inRange, NO_DATE_FILTER, SortSelect, type DateFilter } from "../../app/ListTools";

export function AddNoteModal({ onClose }: { onClose: () => void }) {
  const [no, setNo] = useState("");
  const [title, setTitle] = useState("");
  const [dup, setDup] = useState<{ path: string; title: string | null } | null>(null);
  const [err, setErr] = useState("");
  const reload = useHub((s) => s.reload);
  const tab = useTab();
  useEffect(() => {
    const n = no.trim().replace(/^0+/, "");
    if (!/^\d+$/.test(n)) return setDup(null);
    const t = setTimeout(() => api.findSapNote(n).then(setDup).catch(() => setDup(null)), 200);
    return () => clearTimeout(t);
  }, [no]);
  const create = async () => {
    try {
      const c = await api.createRecord("sap_note", { note_no: no.trim(), title: title.trim() });
      await reload("notes");
      onClose();
      tab.nav({ kind: "record", path: c.path, title: `Note ${no.trim().replace(/^0+/, "")}`, type: "sap-note" });
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal title="Add SAP Note" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary icon="plus" onClick={create} disabled={!no.trim() || !!dup}>Add note</Btn></>}>
      <div className="col">
        <Field label="Note number">
          <input className="field" inputMode="numeric" value={no} onChange={(e) => { setNo(e.target.value); setErr(""); }} placeholder="1234567" />
        </Field>
        {dup && (
          <div className="callout">
            <Icon name="info" />
            <span className="small">
              Note {no.trim().replace(/^0+/, "")} is already saved{dup.title ? `: ${dup.title}` : ""}.{" "}
              <button className="linkbtn" onClick={() => { onClose(); tab.open({ kind: "record", path: dup.path, title: `Note ${no.trim()}`, type: "sap-note" }, "tab"); }}>Open it</button>
            </span>
          </div>
        )}
        <Field label="Title">
          <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="MIRO: tolerance key PP blocks invoice" onKeyDown={(e) => e.key === "Enter" && !dup && no && create()} />
        </Field>
        {err && <div className="small" style={{ color: "var(--bad)" }}>{err}</div>}
        <div className="tiny muted">You fill in purpose, the problem it solves, the solution and where you found it on the next page.</div>
      </div>
    </Modal>
  );
}

export function SapNotes() {
  const notes = useHub((s) => s.data.notes);
  const loaded = useHub((s) => s.loaded.notes);
  const ensure = useHub((s) => s.ensure);
  const opener = useOpener();
  const [q, setQ] = useState("");
  const [comp, setComp] = useState("");
  const [tcode, setTcode] = useState("");
  const [sort, setSort] = useState<"new" | "old" | "no" | "az" | "comp">("new");
  const [dates, setDates] = useState<DateFilter>(NO_DATE_FILTER);
  const bounds = dateBounds(dates);
  const found = (n: Rec) => day(n.fm, "found_on") || str(n.fm, "created").slice(0, 10);
  const [adding, setAdding] = useState(false);
  useEffect(() => ensure("notes", "study"), [ensure]);

  const comps = useMemo(() => [...new Set(notes.map((n) => str(n.fm, "component").split("-").slice(0, 2).join("-")).filter(Boolean))].sort(), [notes]);
  const tcodes = useMemo(() => [...new Set(notes.flatMap((n) => list(n.fm, "tcodes").map((t) => t.toUpperCase())))].sort().slice(0, 20), [notes]);

  const rows = notes
    .filter((n) => !comp || str(n.fm, "component").toUpperCase().startsWith(comp.toUpperCase()))
    .filter((n) => !tcode || list(n.fm, "tcodes").map((t) => t.toUpperCase()).includes(tcode))
    .filter((n) => inRange(found(n), bounds))
    .filter((n) => {
      if (!q.trim()) return true;
      const hay = `${str(n.fm, "note_no")} ${str(n.fm, "title")} ${list(n.fm, "tcodes").join(" ")} ${str(n.fm, "component")} ${str(n.fm, "found_in")} ${list(n.fm, "tags").join(" ")} ${n.body}`.toLowerCase();
      return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
    })
    .sort((a, b) => {
      if (sort === "no") return Number(str(a.fm, "note_no")) - Number(str(b.fm, "note_no"));
      if (sort === "az") return str(a.fm, "title").localeCompare(str(b.fm, "title"), undefined, { sensitivity: "base" });
      if (sort === "comp") return str(a.fm, "component").localeCompare(str(b.fm, "component")) || Number(str(a.fm, "note_no")) - Number(str(b.fm, "note_no"));
      const da = found(a);
      const db = found(b);
      return sort === "new" ? db.localeCompare(da) : da.localeCompare(db);
    });

  return (
    <>
      <PageHead crumbs={["SAP Notes"]} title="SAP Notes collector" sub={`${notes.length} note${notes.length === 1 ? "" : "s"} · note number, purpose, where you found it, what problem it solves`}>
        <Btn primary icon="plus" onClick={() => setAdding(true)}>Add note</Btn>
      </PageHead>
      <div className="row wrap" style={{ marginBottom: 14, gap: 8 }}>
        <div style={{ width: 320 }}>
          <input className="field" placeholder="Search note no., t-code, text…" aria-label="Search notes" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Chip tone={comp === "" ? "acc" : undefined} onClick={() => setComp("")}>All components</Chip>
        {comps.map((c) => <Chip key={c} tone={comp === c ? "acc" : undefined} onClick={() => setComp(comp === c ? "" : c)}>{c}</Chip>)}
        {tcodes.length > 0 && (
          <select className="field slim" style={{ width: 130 }} aria-label="T-code filter" value={tcode} onChange={(e) => setTcode(e.target.value)}>
            <option value="">Any t-code</option>
            {tcodes.map((t) => <option key={t}>{t}</option>)}
          </select>
        )}
        <span className="grow" />
        <DateFilterBar value={dates} onChange={setDates} label="Found" />
        <SortSelect value={sort} onChange={setSort} options={[["new", "Newest first"], ["old", "Oldest first"], ["no", "Note number"], ["az", "Title A–Z"], ["comp", "Component"]]} />
      </div>
      {!loaded ? (
        <Loading />
      ) : notes.length === 0 ? (
        <Card><Empty icon="note" title="Add your first SAP Note" text="Save the note number, what it's for, the problem it solves and where you found it. Duplicates are caught for you." action={<Btn primary icon="plus" onClick={() => setAdding(true)}>Add note</Btn>} /></Card>
      ) : (
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table className="t">
            <thead>
              <tr><th>Note no.</th><th>Title</th><th>Component</th><th>T-codes</th><th>Where found</th><th>Found on</th></tr>
            </thead>
            <tbody>
              {rows.map((n, i) => {
                const v = recordView(n);
                return (
                  <tr key={n.path} style={{ cursor: "pointer", ...rise(i) }} className="rise" onClick={opener.click(v)} onAuxClick={opener.aux(v)} onContextMenu={opener.menu(v, v.kind === "record" ? v.title : "")}>
                    <td><Chip tone="acc">{str(n.fm, "note_no")}</Chip></td>
                    <td style={{ fontWeight: 500 }}>{str(n.fm, "title") || <span className="muted">Untitled</span>}</td>
                    <td>{str(n.fm, "component") && <Chip>{str(n.fm, "component")}</Chip>}</td>
                    <td className="small muted">{list(n.fm, "tcodes").join(", ")}</td>
                    <td className="small">{str(n.fm, "found_in")}</td>
                    <td className="small muted" style={{ whiteSpace: "nowrap" }}>{shortDate(day(n.fm, "found_on"))}</td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={6} className="muted small" style={{ padding: 20 }}>No notes match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {adding && <AddNoteModal onClose={() => setAdding(false)} />}
    </>
  );
}
