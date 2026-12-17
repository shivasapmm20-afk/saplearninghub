// Detail page for any Markdown record: fields on top / at the side, sections below.
import { useEffect, useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import { list, str, unwiki } from "../../lib/fm";
import { shortDate } from "../../lib/dates";
import type { Frontmatter, SearchHit } from "../../lib/types";
import { collectionsFor, useHub, type View } from "../../store/hub";
import { Icon } from "../../app/icons";
import { Btn, Card, Chip, Empty, errText, InlineInput, Loading, PageHead, Stars, useOpener, useTab } from "../../app/ui";
import { viewForPath, kindMeta } from "../../app/hits";
import { SectionEditor } from "./SectionEditor";
import { useRecord, type SaveState } from "./useRecord";
import { recordModule } from "../../app/modules";
import { MODULE } from "../../app/modules";

type FieldKind = "text" | "date" | "number" | "list" | "select" | "readonly" | "stars" | "url" | "datetime";
interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  options?: string[];
  placeholder?: string;
}

const F = (key: string, label: string, kind: FieldKind = "text", extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, kind, ...extra });

export const SCHEMAS: Record<string, FieldDef[]> = {
  "sap-note": [F("component", "Component", "text", { placeholder: "MM-IV-LIV" }), F("version", "Version", "text", { placeholder: "S/4HANA 2023" }), F("found_in", "Found in", "text", { placeholder: "UAT · client A" }), F("found_on", "Found on", "date"), F("tcodes", "T-codes", "list", { placeholder: "MIRO, OMR6" }), F("chapters", "Linked chapters", "list"), F("tags", "Tags", "list")],
  question: [F("topic", "Topic"), F("difficulty", "Difficulty", "select", { options: ["easy", "medium", "hard"] }), F("asked_at", "Asked at", "text", { placeholder: "client interview, 2025" }), F("next_review", "Next review", "date"), F("tags", "Tags", "list")],
  goal: [F("status", "Status", "select", { options: ["active", "paused", "done"] }), F("target_date", "Target date", "date"), F("exams", "Linked exams", "list", { placeholder: "C_TS452" }), F("topics", "Linked topics", "list"), F("tags", "Tags", "list")],
  exam: [F("name", "Name"), F("exam_date", "Exam date", "date"), F("passing_score", "Cut score %", "number"), F("status", "Status", "select", { options: ["preparing", "booked", "passed", "retake"] })],
  link: [F("url", "URL", "url"), F("kind", "Category", "select", { options: ["help.sap.com", "community-blog", "video", "sap-for-me", "press-book", "other"] }), F("topic", "Topic"), F("why", "Why I saved it"), F("tags", "Tags", "list")],
  book: [F("author", "Author"), F("edition", "Edition"), F("sap_release", "SAP release"), F("status", "Status", "select", { options: ["to-read", "reading", "done"] }), F("file", "File or cloud link", "text", { placeholder: "https://drive.google.com/… or attachments/book.pdf" }), F("size_mb", "Size (MB)", "number"), F("category", "Folder", "readonly"), F("tags", "Tags", "list")],
  task: [F("section", "Section", "select", { options: ["work", "study"] }), F("status", "Status", "select", { options: ["draft", "in-progress", "review", "done"] }), F("priority", "Priority", "select", { options: ["low", "med", "high"] }), F("due", "Due", "date"), F("start", "Start", "datetime"), F("end", "End", "datetime"), F("minutes_spent", "Minutes spent", "number"), F("project", "Project / client"), F("tags", "Tags", "list")],
  journal: [F("minutes", "Minutes", "number"), F("mood", "Mood", "stars"), F("studied", "Studied", "list"), F("tags", "Tags", "list")],
};

const TITLE_KEY: Record<string, string> = { question: "question", exam: "code", journal: "date" };

export function SaveBadge({ state }: { state: SaveState }) {
  if (state === "saving" || state === "dirty") return <span className="saved muted"><span className="spinner" style={{ width: 12, height: 12 }} />Saving…</span>;
  if (state === "error") return <span className="saved" style={{ color: "var(--bad)" }}><Icon name="warn" />Not saved</span>;
  return <span className="saved"><Icon name="check" />Saved</span>;
}

function FieldInput({ def, fm, onCommit }: { def: FieldDef; fm: Frontmatter; onCommit: (v: unknown) => void }) {
  const raw = fm[def.key];
  switch (def.kind) {
    case "readonly":
      return <b className="small">{str(fm, def.key) || "—"}</b>;
    case "stars":
      return <Stars value={Number(raw ?? 0)} onChange={(n) => onCommit(n)} size={16} />;
    case "select":
      return (
        <select className="field slim" aria-label={def.label} value={str(fm, def.key)} onChange={(e) => onCommit(e.target.value)}>
          {!def.options!.includes(str(fm, def.key)) && <option value={str(fm, def.key)}>{str(fm, def.key) || "—"}</option>}
          {def.options!.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      );
    case "list":
      return <InlineInput className="field slim" label={def.label} value={list(fm, def.key).join(", ")} placeholder={def.placeholder ?? "comma, separated"} onCommit={(v) => onCommit(v.split(",").map((s) => s.trim()).filter(Boolean))} />;
    case "number":
      return <InlineInput className="field slim" type="number" label={def.label} value={raw === null || raw === undefined ? "" : String(raw)} onCommit={(v) => onCommit(v === "" ? null : Number(v))} />;
    case "date":
      return <InlineInput className="field slim" type="date" label={def.label} value={str(fm, def.key).slice(0, 10)} onCommit={(v) => onCommit(v || null)} />;
    case "datetime":
      return <InlineInput className="field slim" type="datetime-local" label={def.label} value={str(fm, def.key).slice(0, 16)} onCommit={(v) => onCommit(v ? `${v}:00` : null)} />;
    default:
      return <InlineInput className="field slim" label={def.label} value={str(fm, def.key)} placeholder={def.placeholder} onCommit={(v) => onCommit(v)} />;
  }
}

export function FieldGrid({ type, fm, onCommit, cols = 4 }: { type: string; fm: Frontmatter; onCommit: (k: string, v: unknown) => void; cols?: number }) {
  const defs = SCHEMAS[type] ?? [];
  return (
    <div className="g" style={{ gridTemplateColumns: `repeat(${cols},minmax(0,1fr))`, gap: 10, marginBottom: 6 }}>
      {defs.map((d) => (
        <div key={d.key} className="fbox">
          <div className="tiny muted">{d.label}</div>
          <FieldInput def={d} fm={fm} onCommit={(v) => onCommit(d.key, v)} />
        </div>
      ))}
    </div>
  );
}

/** Records elsewhere that mention this one (search on its key term). */
function Backlinks({ term, self }: { term: string; self: string }) {
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const tab = useTab();
  useEffect(() => {
    if (!term) return;
    api.search(term, {}, 0, 12).then((r) => setHits(r.hits.filter((h) => h.path !== self))).catch(() => setHits([]));
  }, [term, self]);
  if (!hits) return <div className="small muted">Looking…</div>;
  if (!hits.length) return <div className="small muted">Nothing links here yet.</div>;
  return (
    <>
      {hits.slice(0, 6).map((h) => (
        <div key={h.path} className="listrow small" style={{ cursor: "pointer" }} onClick={() => tab.open(viewForPath(h.path, h.kind, h.title), "tab")}>
          <Icon name={kindMeta(h.kind)[2]} />
          <span className="grow trunc">{h.title}</span>
          <span className="tiny muted">{kindMeta(h.kind)[1]}</span>
        </div>
      ))}
    </>
  );
}

function ChapterLinks({ names }: { names: string[] }) {
  const chapters = useHub((s) => s.data.chapters);
  const opener = useOpener();
  if (!names.length) return <div className="small muted">Add chapter titles in “Linked chapters”.</div>;
  return (
    <>
      {names.map((n) => {
        const c = chapters.find((x) => x.title.toLowerCase() === unwiki(n).toLowerCase());
        const v: View | null = c ? { kind: "chapter", path: c.path, title: c.title, topic: c.topic, dir: c.dir } : null;
        return (
          <div key={n} className="listrow small" style={{ cursor: v ? "pointer" : undefined }} onClick={v ? opener.click(v) : undefined}>
            <Icon name="note" />
            <span className="grow">{unwiki(n)}</span>
            {!c && <span className="tiny muted">no chapter yet</span>}
          </div>
        );
      })}
    </>
  );
}

export function RecordPage({ path, type }: { path: string; type: string }) {
  const { doc, missing, save, setBody, setFields } = useRecord(path);
  const toast = useHub((s) => s.toast);
  const reload = useHub((s) => s.reload);
  const tab = useTab();
  const [title, setTitle] = useState("");
  const t = type || str(doc?.fm, "type");
  const titleKey = TITLE_KEY[t] ?? "title";
  useEffect(() => setTitle(str(doc?.fm, titleKey)), [doc?.fm, titleKey]);

  if (missing) return <Card><Empty icon="info" title="This file is gone" text={`${path} was moved, renamed or deleted (deleted files sit in the bin for 30 days).`} /></Card>;
  if (!doc) return <Loading />;

  const mod = recordModule(t);
  const commit = (k: string, v: unknown) => void setFields({ [k]: v });
  const del = async () => {
    try {
      const trash = await api.deletePath(path);
      void reload(...collectionsFor([path]));
      toast("Moved to the bin", "ok", { label: "Undo", run: () => void api.restoreTrash(trash).then(() => reload(...collectionsFor([path]))) });
      if (tab.canBack) tab.back();
      else tab.nav({ kind: "module", module: mod });
    } catch (e) {
      toast(errText(e), "bad");
    }
  };

  const noteNo = str(doc.fm, "note_no");
  const heading: ReactNode =
    t === "sap-note" ? (
      <span className="row" style={{ gap: 10, alignItems: "baseline" }}>
        <span>{noteNo} ·</span>
        <InlineInput className="h1input bare" label="Title" value={title} onCommit={(v) => commit("title", v)} />
      </span>
    ) : t === "journal" ? (
      shortDate(str(doc.fm, "date"))
    ) : (
      <InlineInput className="h1input bare" label="Title" value={title} onCommit={(v) => commit(titleKey, v)} />
    );

  const side: ReactNode[] = [];
  if (t === "sap-note") {
    side.push(<Card key="tc" title="T-codes"><div className="row wrap" style={{ gap: 6 }}>{list(doc.fm, "tcodes").length ? list(doc.fm, "tcodes").map((c) => <Chip key={c}>{c}</Chip>) : <span className="small muted">None yet</span>}</div></Card>);
    side.push(<Card key="ch" title="Linked chapters"><ChapterLinks names={list(doc.fm, "chapters")} /></Card>);
    side.push(<Card key="bl" title="Backlinks"><Backlinks term={noteNo} self={path} /></Card>);
  } else if (t === "link") {
    side.push(<Card key="open" title="Open"><Btn primary icon="ext" onClick={() => void api.openUrl(str(doc.fm, "url"))}>Open in browser</Btn></Card>);
  } else if (t === "book") {
    const file = str(doc.fm, "file");
    side.push(<Card key="open" title="Open the book">{file ? <Btn primary icon="ext" onClick={() => void (/^https?:/.test(file) ? api.openUrl(file) : api.openExternal(`${path.slice(0, path.lastIndexOf("/"))}/${file}`))}>Open book</Btn> : <div className="small muted">Add a cloud link or a file in “File or cloud link”.</div>}</Card>);
  } else if (t === "question" || t === "goal") {
    side.push(<Card key="bl" title="Related"><Backlinks term={str(doc.fm, t === "goal" ? "title" : "topic")} self={path} /></Card>);
  }

  const placeholders: Record<string, string> = {
    Purpose: "What the note is for…",
    "Problem it solves": "The error or symptom it fixes…",
    "Solution / steps": "What to change, in which t-code…",
    "My notes": "Where you used it, client specifics…",
    "Model answer": "Your answer, in your own words…",
    "Common follow-ups": "Follow-up questions an interviewer may ask…",
  };

  return (
    <>
      <PageHead crumbs={[MODULE[mod].label, title || path.split("/").pop()]} title={heading}>
        <SaveBadge state={save} />
        {t === "sap-note" && <Btn icon="link" onClick={() => void api.openUrl(`https://me.sap.com/notes/${noteNo}`)}>Open on SAP for Me</Btn>}
        <Btn icon="trash" ghost onClick={del} title="Move to bin">Delete</Btn>
      </PageHead>
      <div className="g" style={{ gridTemplateColumns: side.length ? "minmax(0,1fr) 300px" : "minmax(0,1fr)", alignItems: "start" }}>
        <div className="card editor rise" style={{ padding: "24px 30px" }}>
          <FieldGrid type={t} fm={doc.fm} onCommit={commit} />
          <SectionEditor body={doc.body} onChange={setBody} placeholders={placeholders} />
        </div>
        {side.length > 0 && <div className="col" style={{ gap: 14 }}>{side}</div>}
      </div>
      <div className="tiny muted" style={{ marginTop: 10 }}>{path} · saves as you type · plain Markdown you can open anywhere</div>
    </>
  );
}
