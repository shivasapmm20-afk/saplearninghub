// Topic page: the chapters (Word files) in one topic folder.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { relative } from "../../lib/dates";
import { useHub } from "../../store/hub";
import { WordIcon } from "../../app/icons";
import { Btn, Card, Empty, errText, Loading, PageHead, rise, useOpener, useTab, openItems } from "../../app/ui";
import { chapterView, openInWord } from "./StudyHome";
import { useStudyActions } from "./actions";
import type { ChapterSummary } from "../../lib/types";

export function TopicPage({ dir, name }: { dir: string; name: string }) {
  const all = useHub((s) => s.data.chapters);
  const loaded = useHub((s) => s.loaded.study);
  const ensure = useHub((s) => s.ensure);
  const reload = useHub((s) => s.reload);
  const toast = useHub((s) => s.toast);
  const showMenu = useHub((s) => s.showMenu);
  const tab = useTab();
  const opener = useOpener();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [topicEdit, setTopicEdit] = useState(false);
  const [topicName, setTopicName] = useState(name);
  useEffect(() => ensure("study"), [ensure]);

  const chapters = all.filter((c) => c.dir.startsWith(`${dir}/`));
  const topic = { name, dir, chapter_count: chapters.length, modified: null };
  const acts = useStudyActions({
    onTopicRenamed: (t) => tab.nav({ kind: "topic", dir: t.dir, name: t.name }),
    onDeleted: () => undefined,
  });

  const rename = async (c: ChapterSummary) => {
    const t = draft.trim();
    setRenaming(null);
    if (!t || t === c.title) return;
    try {
      await api.studyRenameChapter(c.dir, t);
      await reload("study");
      toast(`Renamed to ${t}.docx (folder and Word file)`, "ok");
    } catch (e) {
      toast(errText(e), "bad");
    }
  };

  const renameTopic = async () => {
    setTopicEdit(false);
    const t = topicName.trim();
    if (!t || t === name) return setTopicName(name);
    try {
      const r = await api.studyRenameTopic(dir, t);
      await reload("study");
      tab.nav({ kind: "topic", dir: r.dir, name: r.name });
    } catch (e) {
      toast(errText(e), "bad");
      setTopicName(name);
    }
  };

  const menu = (c: ChapterSummary, e: React.MouseEvent) => {
    e.preventDefault();
    showMenu(e.clientX, e.clientY, [
      { label: "Open in Word", icon: "ext", run: () => void openInWord(c.path) },
      ...openItems(chapterView(c), tab.nav),
      { divider: true },
      { label: "Rename", icon: "edit", run: () => { setDraft(c.title); setRenaming(c.dir); } },
      { label: "Show in folder", icon: "folder", run: () => void api.revealInExplorer(c.path) },
      { divider: true },
      { label: "Move to bin…", icon: "trash", danger: true, run: () => acts.deleteChapter(c) },
    ], c.title);
  };

  return (
    <>
      <PageHead
        crumbs={["Study", name]}
        title={topicEdit ? (
          <input className="field h1input" autoFocus value={topicName} aria-label="Topic name" onChange={(e) => setTopicName(e.target.value)} onBlur={renameTopic} onKeyDown={(e) => { if (e.key === "Enter") void renameTopic(); if (e.key === "Escape") { setTopicEdit(false); setTopicName(name); } }} />
        ) : (
          <span onDoubleClick={() => setTopicEdit(true)} title="Double-click to rename">{name}</span>
        )}
        sub={`${chapters.length} chapter${chapters.length === 1 ? "" : "s"} · folder ${dir}/`}
      >
        <Btn icon="edit" onClick={() => acts.renameTopic(topic)}>Rename topic</Btn>
        <Btn icon="trash" onClick={() => acts.deleteTopic(topic, chapters.length)}>Delete topic</Btn>
        <Btn icon="folder" onClick={() => void api.revealInExplorer(dir)}>Show in folder</Btn>
        <Btn primary icon="plus" onClick={() => tab.nav({ kind: "new-chapter", topic: name })}>New chapter</Btn>
      </PageHead>
      {!loaded ? (
        <Loading />
      ) : chapters.length === 0 ? (
        <Card>
          <Empty icon="note" title="Create your first chapter" text="Type a chapter title and the app makes the Word file and opens it for you." action={<Btn primary icon="plus" onClick={() => tab.nav({ kind: "new-chapter", topic: name })}>New chapter</Btn>} />
        </Card>
      ) : (
        <div className="card" style={{ padding: "6px 18px" }}>
          {chapters.map((c, i) => {
            const v = chapterView(c);
            return (
              <div key={c.dir} className="listrow rise" style={{ cursor: "pointer", padding: "12px 4px", ...rise(i) }} onClick={renaming === c.dir ? undefined : opener.click(v)} onAuxClick={opener.aux(v)} onContextMenu={(e) => menu(c, e)}>
                <span className="tiny muted" style={{ width: 22 }}>{String(i + 1).padStart(2, "0")}</span>
                <WordIcon size={30} />
                <div className="grow" onDoubleClick={(e) => { e.stopPropagation(); setDraft(c.title); setRenaming(c.dir); }}>
                  {renaming === c.dir ? (
                    <input className="field" autoFocus value={draft} aria-label="Chapter title" onClick={(e) => e.stopPropagation()} onChange={(e) => setDraft(e.target.value)} onBlur={() => void rename(c)} onKeyDown={(e) => { if (e.key === "Enter") void rename(c); if (e.key === "Escape") setRenaming(null); }} />
                  ) : (
                    <>
                      <div style={{ fontWeight: 600 }}>{c.title}</div>
                      <div className="tiny muted">{c.path.split("/").pop()}</div>
                    </>
                  )}
                </div>
                <span className="small muted" style={{ width: 130 }}>saved {relative(c.modified)}</span>
                <Btn small ghost icon="edit" title="Rename chapter" onClick={(e) => { e.stopPropagation(); acts.renameChapter(c); }} />
                <Btn small ghost icon="trash" title="Move chapter to bin" onClick={(e) => { e.stopPropagation(); acts.deleteChapter(c); }} />
                <Btn small onClick={(e) => { e.stopPropagation(); void openInWord(c.path); }}>Open in Word</Btn>
              </div>
            );
          })}
        </div>
      )}
      {acts.dialog}
      <div className="small muted" style={{ marginTop: 10 }}>Double-click a title to rename: the Word file and folder are renamed with it. Right-click for more.</div>
    </>
  );
}
