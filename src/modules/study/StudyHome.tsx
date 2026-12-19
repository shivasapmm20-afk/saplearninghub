// Study home (spec 9.1, knowledge-base style): search hero, topic cards, recent chapters.
import { isCard } from "../../lib/large";
import { useStudyActions } from "./actions";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { relative } from "../../lib/dates";
import { useHub, type View } from "../../store/hub";
import { Icon, WordIcon, type IconName } from "../../app/icons";
import { Btn, Card, Chip, Empty, errText, Field, Loading, Modal, openItems, rise, useOpener, useTab } from "../../app/ui";
import type { ChapterSummary, SearchHit } from "../../lib/types";
import { DocMatches, matchesOf } from "../../app/DocMatches";

const TOPIC_ICONS: IconName[] = ["layers", "tree", "note", "library", "target", "flag", "trend", "user", "book", "check"];

export function chapterView(c: ChapterSummary): View {
  return { kind: "chapter", path: c.path, title: c.title, topic: c.topic, dir: c.dir };
}

export async function openInWord(path: string) {
  const { toast } = useHub.getState();
  try {
    await api.openExternal(path);
  } catch (e) {
    toast(`Couldn't open Word: ${errText(e)}`, "bad");
  }
}

export function NewTopicModal({ onClose, onCreated }: { onClose: () => void; onCreated?: (name: string, dir: string) => void }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const reload = useHub((s) => s.reload);
  const create = async () => {
    try {
      const t = await api.studyCreateTopic(name.trim());
      await reload("study");
      onCreated?.(t.name, t.dir);
      onClose();
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal title="New topic" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary icon="plus" onClick={create} disabled={!name.trim()}>Create topic</Btn></>}>
      <Field label="Topic name" hint="For example Procurement, Account Determination or Invoice Verification.">
        <input className="field" value={name} onChange={(e) => { setName(e.target.value); setErr(""); }} onKeyDown={(e) => e.key === "Enter" && name.trim() && create()} />
      </Field>
      {err && <div className="small" style={{ color: "var(--bad)", marginTop: 8 }}>{err}</div>}
    </Modal>
  );
}

function fmtSize(b: number): string {
  return b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
}

/** Topic > Chapter tree table (expand / collapse), replacing the card grid. */
/** Matches inside the Word chapters for the Study search box. */
function InsideDocs({ q }: { q: string }) {
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) {
      setHits(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api.search(text, { kinds: ["chapter"] }, 0, 40).then((r) => live && setHits(r.hits.filter((h) => matchesOf(h).length > 0))).catch(() => live && setHits([]));
    }, 220);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  if (!hits) return null;
  const places = hits.reduce((a, h) => a + matchesOf(h).length, 0);
  return (
    <div className="insidedocs" style={{ padding: "4px 18px 8px" }}>
      <div className="row" style={{ gap: 8, padding: "10px 0 4px" }}>
        <Icon name="search" />
        <b>Inside your Word documents</b>
        <span className="muted small">{hits.length ? `${places} place${places === 1 ? "" : "s"} in ${hits.length} document${hits.length === 1 ? "" : "s"}` : `No document mentions “${q.trim()}”`}</span>
      </div>
      {hits.map((h) => (
        <div key={h.path} className="idoc">
          <WordIcon size={26} />
          <div style={{ minWidth: 0 }}>
            <div className="idoc-h">
              <b onClick={() => void openInWord(h.path)} title="Open in Word">{h.title}</b>
              <span className="tiny muted">{h.breadcrumb.slice(1, 2).join(" › ")} · {matchesOf(h).length} match{matchesOf(h).length === 1 ? "" : "es"}</span>
            </div>
            <DocMatches hit={h} max={4} onOpen={() => void openInWord(h.path)} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function StudyTree({ query, onQuery }: { query?: string; onQuery?: (q: string) => void } = {}) {
  const topics = useHub((s) => s.data.topics);
  const chapters = useHub((s) => s.data.chapters);
  const tab = useTab();
  const opener = useOpener();
  const showMenu = useHub((s) => s.showMenu);
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem("hub.studyTree") ?? "{}");
    } catch {
      return {};
    }
  });
  const [ownFilter, setOwnFilter] = useState("");
  const filter = query ?? ownFilter;
  const setFilter = onQuery ?? setOwnFilter;
  const save = (o: Record<string, boolean>) => {
    setOpen(o);
    localStorage.setItem("hub.studyTree", JSON.stringify(o));
  };
  const acts = useStudyActions();
  const f = filter.trim().toLowerCase();
  const rows = topics.map((t, i) => {
    const kids = chapters.filter((c) => c.dir.startsWith(`${t.dir}/`)).filter((c) => !f || c.title.toLowerCase().includes(f) || t.name.toLowerCase().includes(f));
    const last = kids.reduce((a, c) => ((c.modified ?? "") > a ? c.modified ?? "" : a), t.modified ?? "");
    return { t, i, kids, last };
  }).filter((r) => !f || r.kids.length || r.t.name.toLowerCase().includes(f));
  const allOpen = rows.length > 0 && rows.every((r) => open[r.t.dir]);
  const isOpen = (dir: string) => !!open[dir] || !!f;

  return (
    <div className="card treetable rise" style={{ padding: 0 }}>
      <div className="row tt-tools">
        <input className="field slim" style={{ maxWidth: 280 }} placeholder="Search names and text inside Word…" aria-label="Search chapters" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <span className="grow" />
        <Btn small ghost icon={allOpen ? "chev" : "chevd"} onClick={() => save(Object.fromEntries(rows.map((r) => [r.t.dir, !allOpen])))}>{allOpen ? "Collapse all" : "Expand all"}</Btn>
      </div>
      <InsideDocs q={filter} />
      <table className="t tt" role="treegrid">
        <thead>
          <tr><th>Name</th><th style={{ width: 120 }}>Chapters</th><th style={{ width: 160 }}>Last saved</th><th style={{ width: 90 }}>Size</th><th style={{ width: 230 }} /></tr>
        </thead>
        <tbody>
          {rows.map(({ t, i, kids, last }) => {
            const tv: View = { kind: "topic", dir: t.dir, name: t.name };
            const on = isOpen(t.dir);
            return [
              <tr key={t.dir} className="tt-topic" aria-expanded={on} onClick={() => save({ ...open, [t.dir]: !open[t.dir] })} onContextMenu={(e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, [...openItems(tv, tab.nav), { label: "New chapter here", icon: "plus", run: () => tab.nav({ kind: "new-chapter", topic: t.name }) }, { label: "Show in folder", icon: "folder", run: () => void api.revealInExplorer(t.dir) }, { divider: true }, ...acts.topicMenuItems(t, t.chapter_count)], t.name); }} onAuxClick={opener.aux(tv)}>
                <td>
                  <div className="row" style={{ gap: 10 }}>
                    <span className={`tt-caret ${on ? "on" : ""}`}><Icon name="chev" /></span>
                    <span className="tt-ic"><Icon name={TOPIC_ICONS[i % TOPIC_ICONS.length]} /></span>
                    <b>{t.name}</b>
                  </div>
                </td>
                <td><Chip>{t.chapter_count}</Chip></td>
                <td className="small muted">{relative(last || null)}</td>
                <td />
                <td style={{ textAlign: "right" }}>
                  <Btn small ghost icon="arrow" onClick={(e) => { e.stopPropagation(); opener.click(tv)(e); }}>Open</Btn>
                  <Btn small ghost icon="plus" title="New chapter here" onClick={(e) => { e.stopPropagation(); tab.nav({ kind: "new-chapter", topic: t.name }); }} />
                  <Btn small ghost icon="edit" title="Rename topic" className="tt-act" onClick={(e) => { e.stopPropagation(); acts.renameTopic(t); }} />
                  <Btn small ghost icon="trash" title="Move topic to bin" className="tt-act" onClick={(e) => { e.stopPropagation(); acts.deleteTopic(t, t.chapter_count); }} />
                </td>
              </tr>,
              on && kids.map((c, j) => {
                const v = chapterView(c);
                return (
                  <tr key={c.path} className="tt-chapter" style={rise(j)} onClick={opener.click(v)} onAuxClick={opener.aux(v)} onDoubleClick={() => void openInWord(c.path)}
                    onContextMenu={(e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, [{ label: "Open in Word", icon: "ext", run: () => void openInWord(c.path) }, ...openItems(v, tab.nav), { label: "Show in folder", icon: "folder", run: () => void api.revealInExplorer(c.path) }, { divider: true }, ...acts.chapterMenuItems(c)], c.title); }}>
                    <td>
                      <div className="row" style={{ gap: 10, paddingLeft: 46 }}>
                        <WordIcon size={22} />
                        <span style={{ fontWeight: 500 }}>{c.title}</span>
                      </div>
                    </td>
                    <td className="tiny muted">{isCard(c.path) ? <span title="Over 50 MB, kept in your Google Drive">.docx · in Google Drive</span> : ".docx"}</td>
                    <td className="small muted">{relative(c.modified)}</td>
                    <td className="small muted">{isCard(c.path) ? "50+ MB" : fmtSize(c.size)}</td>
                    <td style={{ textAlign: "right" }}>
                      <Btn small ghost icon="edit" title="Rename chapter" className="tt-act" onClick={(e) => { e.stopPropagation(); acts.renameChapter(c); }} />
                      <Btn small ghost icon="trash" title="Move chapter to bin" className="tt-act" onClick={(e) => { e.stopPropagation(); acts.deleteChapter(c); }} />
                      <Btn small onClick={(e) => { e.stopPropagation(); void openInWord(c.path); }}>Open in Word</Btn>
                    </td>
                  </tr>
                );
              }),
              on && kids.length === 0 && (
                <tr key={`${t.dir}-empty`} className="tt-chapter"><td colSpan={5} className="small muted" style={{ paddingLeft: 66 }}>No chapters yet · <button className="linkbtn" onClick={() => tab.nav({ kind: "new-chapter", topic: t.name })}>create one</button></td></tr>
              ),
            ];
          })}
        </tbody>
      </table>
      {acts.dialog}
      <div className="tiny muted" style={{ padding: "10px 16px" }}>Click a topic to expand or collapse · double-click a chapter to open it in Word · right-click for more</div>
    </div>
  );
}

export function StudyHome() {
  const topics = useHub((s) => s.data.topics);
  const chapters = useHub((s) => s.data.chapters);
  const loaded = useHub((s) => s.loaded.study);
  const ensure = useHub((s) => s.ensure);
  const tab = useTab();
  const opener = useOpener();
  const [newTopic, setNewTopic] = useState(false);
  const [q, setQ] = useState("");
  useEffect(() => ensure("study"), [ensure]);

  const recent = [...chapters].sort((a, b) => (b.modified ?? "").localeCompare(a.modified ?? "")).slice(0, 6);

  return (
    <>
      <div className="hero rise" style={rise(0)}>
        <h2>What do you want to find?</h2>
        <div style={{ opacity: 0.9 }}>
          {topics.length} topic{topics.length === 1 ? "" : "s"} · {chapters.length} chapter{chapters.length === 1 ? "" : "s"} · each chapter is one Word file
        </div>
        <label className="sbox" style={{ width: "100%" }}>
          <Icon name="search" />
          <input className="grow sbox-in" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chapter names and the text inside your Word files… e.g. “OBYC”" aria-label="Search inside Study" />
          {q && <button className="sbox-x" onClick={() => setQ("")} aria-label="Clear search">×</button>}
        </label>
      </div>
      <div className="pagehead" style={{ marginTop: 26 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>Topics</h2>
          <div className="muted small">Topic › Chapter › Word file. Nothing else to fill in.</div>
        </div>
        <div className="row">
          <Btn icon="plus" onClick={() => setNewTopic(true)}>New topic</Btn>
          <Btn primary icon="plus" onClick={() => tab.nav({ kind: "new-chapter" })}>New chapter</Btn>
        </div>
      </div>
      {!loaded ? (
        <Loading />
      ) : topics.length === 0 ? (
        <Card>
          <Empty icon="book" title="Create your first topic" text="A topic is a folder such as Procurement. Inside it, each chapter is a Word document named after the chapter." action={<Btn primary icon="plus" onClick={() => tab.nav({ kind: "new-chapter" })}>New chapter</Btn>} />
        </Card>
      ) : (
        <StudyTree query={q} onQuery={setQ} />
      )}
      {recent.length > 0 && (
        <Card title="Recently edited" style={{ marginTop: 18 }} className="rise">
          {recent.map((c) => {
            const v = chapterView(c);
            return (
              <div key={c.path} className="listrow" style={{ cursor: "pointer" }} onClick={opener.click(v)} onAuxClick={opener.aux(v)} onContextMenu={opener.menu(v, c.title)}>
                <WordIcon size={28} />
                <div className="grow">
                  <div style={{ fontWeight: 500 }}>{c.title}.docx</div>
                  <div className="tiny muted">{c.topic} · saved {relative(c.modified)}</div>
                </div>
                <Btn small onClick={(e) => { e.stopPropagation(); void openInWord(c.path); }}>Open in Word</Btn>
              </div>
            );
          })}
        </Card>
      )}
      {newTopic && <NewTopicModal onClose={() => setNewTopic(false)} onCreated={(name, dir) => tab.nav({ kind: "topic", dir, name })} />}
    </>
  );
}

