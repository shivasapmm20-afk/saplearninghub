// Chapter tab: the Word file is the master; this page opens it and shows its sync state.
import { useEffect } from "react";
import { api } from "../../lib/api";
import { hhmm, relative } from "../../lib/dates";
import { useHub, type View } from "../../store/hub";
import { Icon, WordIcon } from "../../app/icons";
import { Btn, Chip, PageHead } from "../../app/ui";
import { openInWord } from "./StudyHome";
import { useStudyActions } from "./actions";
import { useTab } from "../../app/ui";

export function ChapterPage({ view }: { view: Extract<View, { kind: "chapter" }> }) {
  const chapter = useHub((s) => s.data.chapters.find((c) => c.path === view.path));
  const sync = useHub((s) => s.sync?.status);
  const ensure = useHub((s) => s.ensure);
  useEffect(() => ensure("study"), [ensure]);
  const modified = chapter?.modified ?? null;
  const pushed = sync?.last_synced_at && modified && sync.last_synced_at >= modified;
  const missing = useHub((s) => s.loaded.study) && !chapter;
  const tab = useTab();
  const acts = useStudyActions({
    onChapterRenamed: (c) => tab.nav({ kind: "chapter", path: c.path, title: c.title, topic: c.topic, dir: c.dir }),
    onDeleted: () => (tab.canBack ? tab.back() : tab.nav({ kind: "module", module: "study" })),
  });

  return (
    <>
      <PageHead crumbs={["Study", view.topic, view.title]} title="" />
      <div className="card chaptercard rise">
        <div style={{ display: "inline-block" }} className="wordfloat"><WordIcon size={84} /></div>
        <h1 className="h1" style={{ marginTop: 14 }}>{view.title}</h1>
        <div className="muted">{missing ? "This Word file was moved or renamed." : "Opens in Microsoft Word · the Word file is the master copy"}</div>
        <div className="fm" style={{ margin: "18px auto 0", display: "inline-block", textAlign: "left" }}>{view.path}</div>
        <div className="row" style={{ justifyContent: "center", marginTop: 20, gap: 10 }}>
          <button className="btn primary" onClick={() => void openInWord(view.path)} disabled={missing}>
            <WordIcon size={18} />
            Open in Word
          </button>
          <Btn icon="folder" onClick={() => void api.revealInExplorer(view.path)}>Show in folder</Btn>
          {chapter && <Btn icon="edit" onClick={() => acts.renameChapter(chapter)}>Rename</Btn>}
          {chapter && <Btn icon="trash" onClick={() => acts.deleteChapter(chapter)}>Delete</Btn>}
        </div>
        {acts.dialog}
        <div className="row" style={{ justifyContent: "center", marginTop: 22, gap: 8 }}>
          {modified && <Chip tone="ok" icon="check">Saved in Word {relative(modified)}</Chip>}
          {sync && (pushed ? (
            <Chip tone="ok" icon="github">Pushed to GitHub {sync.last_synced_at ? hhmm(new Date(sync.last_synced_at)) : ""}</Chip>
          ) : sync.state === "failed" ? (
            <Chip tone="bad" icon="x">Sync failed · {sync.message}</Chip>
          ) : (
            <Chip tone="info" icon="sync">Waiting to sync</Chip>
          ))}
        </div>
        <div className="small muted" style={{ marginTop: 22, maxWidth: 520, marginInline: "auto" }}>
          <Icon name="info" /> Write, paste screenshots and draw with the pen in Word. Every save is picked up and pushed to GitHub within a few seconds, and the text becomes searchable here.
        </div>
      </div>
    </>
  );
}
