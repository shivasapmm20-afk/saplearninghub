// Rename and delete for Study topics and chapters, shared by the tree, the
// topic page and the chapter tab. Delete moves to the bin (restorable) after a
// confirm, and the toast offers Undo.
import { useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import { isCard } from "../../lib/large";
import type { ChapterSummary, TopicSummary } from "../../lib/types";
import { useHub, type MenuItem } from "../../store/hub";
import { Btn, errText, Field, Modal } from "../../app/ui";

type Pending =
  | { kind: "rename-chapter"; c: ChapterSummary }
  | { kind: "rename-topic"; t: TopicSummary }
  | { kind: "delete-chapter"; c: ChapterSummary }
  | { kind: "delete-topic"; t: TopicSummary; count: number };

export interface StudyActions {
  renameChapter: (c: ChapterSummary) => void;
  renameTopic: (t: TopicSummary) => void;
  deleteChapter: (c: ChapterSummary) => void;
  deleteTopic: (t: TopicSummary, count: number) => void;
  chapterMenuItems: (c: ChapterSummary) => MenuItem[];
  topicMenuItems: (t: TopicSummary, count: number) => MenuItem[];
  /** Render this once in the component that uses the hook. */
  dialog: ReactNode;
}

export function useStudyActions(opts: { onTopicRenamed?: (t: TopicSummary) => void; onChapterRenamed?: (c: ChapterSummary) => void; onDeleted?: () => void } = {}): StudyActions {
  const reload = useHub((s) => s.reload);
  const toast = useHub((s) => s.toast);
  const [p, setP] = useState<Pending | null>(null);
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const start = (x: Pending, initial = "") => {
    setP(x);
    setName(initial);
    setErr("");
  };
  const close = () => !busy && setP(null);

  const run = async () => {
    if (!p) return;
    setBusy(true);
    setErr("");
    try {
      if (p.kind === "rename-chapter") {
        const t = name.trim();
        if (t && t !== p.c.title) {
          const r = await api.studyRenameChapter(p.c.dir, t);
          await reload("study");
          toast(`Renamed to “${t}” (folder and Word file)`, "ok");
          opts.onChapterRenamed?.(r);
        }
      } else if (p.kind === "rename-topic") {
        const t = name.trim();
        if (t && t !== p.t.name) {
          const r = await api.studyRenameTopic(p.t.dir, t);
          await reload("study");
          toast(`Topic renamed to “${t}”`, "ok");
          opts.onTopicRenamed?.(r);
        }
      } else {
        const dir = p.kind === "delete-chapter" ? p.c.dir : p.t.dir;
        const label = p.kind === "delete-chapter" ? p.c.title : p.t.name;
        const trash = await api.deletePath(dir);
        await reload("study");
        toast(`Moved “${label}” to the bin`, "ok", {
          label: "Undo",
          run: () => void api.restoreTrash(trash).then(() => reload("study")).then(() => toast(`Restored “${label}”`, "ok")),
        });
        opts.onDeleted?.();
      }
      setP(null);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const renameChapter = (c: ChapterSummary) => start({ kind: "rename-chapter", c }, c.title);
  const renameTopic = (t: TopicSummary) => start({ kind: "rename-topic", t }, t.name);
  const deleteChapter = (c: ChapterSummary) => start({ kind: "delete-chapter", c });
  const deleteTopic = (t: TopicSummary, count: number) => start({ kind: "delete-topic", t, count });

  const chapterMenuItems = (c: ChapterSummary): MenuItem[] => [
    { label: "Rename…", icon: "edit", run: () => renameChapter(c) },
    { label: "Move to bin…", icon: "trash", danger: true, run: () => deleteChapter(c) },
  ];
  const topicMenuItems = (t: TopicSummary, count: number): MenuItem[] => [
    { label: "Rename topic…", icon: "edit", run: () => renameTopic(t) },
    { label: "Move topic to bin…", icon: "trash", danger: true, run: () => deleteTopic(t, count) },
  ];

  let dialog: ReactNode = null;
  if (p) {
    const renaming = p.kind === "rename-chapter" || p.kind === "rename-topic";
    const title =
      p.kind === "rename-chapter" ? "Rename chapter" : p.kind === "rename-topic" ? "Rename topic" : p.kind === "delete-chapter" ? `Move “${p.c.title}” to the bin?` : `Move topic “${p.t.name}” to the bin?`;
    dialog = (
      <Modal
        title={title}
        onClose={close}
        footer={
          <>
            <Btn onClick={close} disabled={busy}>Cancel</Btn>
            <Btn primary={renaming} className={renaming ? "" : "danger"} icon={renaming ? "check" : "trash"} disabled={busy || (renaming && !name.trim())} onClick={() => void run()}>
              {busy ? "Working…" : renaming ? "Rename" : "Move to bin"}
            </Btn>
          </>
        }
      >
        <form onSubmit={(e) => { e.preventDefault(); void run(); }} className="col">
          {renaming ? (
            <Field label={p.kind === "rename-chapter" ? "Chapter title" : "Topic name"} hint={p.kind === "rename-chapter" ? "The folder and the Word file are renamed together. Close the file in Word first." : "All chapters in this topic move with it."}>
              <input className="field" autoFocus value={name} onChange={(e) => { setName(e.target.value); setErr(""); }} onFocus={(e) => e.currentTarget.select()} />
            </Field>
          ) : p.kind === "delete-chapter" ? (
            <div className="small">
              The chapter folder and its Word file go to the bin. You can bring them back with Undo, or later from Settings &gt; Sync &gt; Bin.
              {isCard(p.c.path) && <div className="muted" style={{ marginTop: 8 }}>This is a big file kept in your Google Drive. The copy in Drive is left untouched.</div>}
            </div>
          ) : (
            <div className="small">
              {p.count > 0 ? `The topic and its ${p.count} chapter${p.count === 1 ? "" : "s"} go to the bin.` : "The empty topic goes to the bin."} You can bring them back with Undo, or later from Settings &gt; Sync &gt; Bin.
            </div>
          )}
          {err && <div className="small" style={{ color: "var(--bad)" }}>{err}</div>}
        </form>
      </Modal>
    );
  }

  return { renameChapter, renameTopic, deleteChapter, deleteTopic, chapterMenuItems, topicMenuItems, dialog };
}
