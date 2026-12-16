// New chapter (spec 9.1, agreed change): Topic + title only -> <Chapter>.docx, opened in Word.
import { useEffect, useState } from "react";
import { api, inTauri, isHubError } from "../../lib/api";
import { GOOGLE_DRIVE_URL, isCard } from "../../lib/large";
import { useHub } from "../../store/hub";
import { Icon, WordIcon } from "../../app/icons";
import { Btn, Card, Chip, errText, Field, PageHead, useTab } from "../../app/ui";

export function NewChapter({ topic }: { topic?: string }) {
  const topics = useHub((s) => s.data.topics);
  const ensure = useHub((s) => s.ensure);
  const reload = useHub((s) => s.reload);
  const toast = useHub((s) => s.toast);
  const tab = useTab();
  const [t, setT] = useState(topic ?? "");
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");
  const [needDrive, setNeedDrive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"new" | "import">("new");
  const [source, setSource] = useState("");

  const pickFile = async () => {
    let picked: string | null = null;
    if (inTauri()) {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const r = await open({ multiple: false, directory: false, filters: [{ name: "Word document", extensions: ["docx"] }] });
      picked = typeof r === "string" ? r : null;
    } else {
      picked = "C:\\Users\\Shiva\\Documents\\Pricing Procedure M-08.docx";
    }
    if (!picked) return;
    setSource(picked);
    setErr("");
    const base = picked.split(/[\\/]/).pop()!.replace(/\.docx$/i, "");
    if (!title.trim()) setTitle(base);
  };
  useEffect(() => ensure("study"), [ensure]);
  useEffect(() => {
    if (!t && topics.length) setT(topics[0].name);
  }, [topics, t]);

  const create = async () => {
    if (!t.trim() || !title.trim()) return;
    setBusy(true);
    setErr("");
    setNeedDrive(false);
    try {
      const c = mode === "import" ? await api.studyImportChapter(t.trim(), title.trim(), source, true) : await api.studyCreateChapter(t.trim(), title.trim(), true);
      await reload("study");
      const inDrive = isCard(c.path);
      const name = c.path.split("/").pop()!.replace(/\.cloud\.md$/i, "").replace(/\.docx$/i, "");
      toast(inDrive ? `${name}.docx is over 50 MB, so it's kept in your Google Drive (SAP Learning Hub folder). It opens from the Hub as usual · opening Word` : mode === "import" ? `Imported as ${name}.docx · opening Word` : `Created ${name}.docx · opening Word`, "ok");
      tab.nav({ kind: "chapter", path: c.path, title: name, topic: c.dir.split("/")[1] ?? t, dir: c.dir });
    } catch (e) {
      setErr(errText(e));
      setNeedDrive(isHubError(e) && e.kind === "too_large");
    } finally {
      setBusy(false);
    }
  };

  const fileName = title.replace(/[<>:"/\\|?*]/g, "").trim() || "Chapter";

  return (
    <>
      <PageHead crumbs={["Study", "New chapter"]} title="New chapter" />
      <div className="g" style={{ gridTemplateColumns: "minmax(0,520px) minmax(0,1fr)", alignItems: "start" }}>
        <Card title={`New chapter${t ? ` in ${t}` : ""}`}>
          <form onSubmit={(e) => { e.preventDefault(); void create(); }} className="col">
            <div className="choice2" role="radiogroup" aria-label="Word file">
              <button type="button" role="radio" aria-checked={mode === "new"} className={`opt ${mode === "new" ? "on" : ""}`} onClick={() => setMode("new")}>
                <WordIcon size={30} />
                <b>Create a new Word file</b>
                <span className="tiny muted">Blank document with the title as its heading</span>
              </button>
              <button type="button" role="radio" aria-checked={mode === "import"} className={`opt ${mode === "import" ? "on" : ""}`} onClick={() => setMode("import")}>
                <span className="importic"><Icon name="upload" /></span>
                <b>Import an existing Word file</b>
                <span className="tiny muted">Copies your .docx in; the original stays where it is</span>
              </button>
            </div>
            {mode === "import" && (
              <Field label="Word file on this PC">
                <div className="row">
                  <input className="field grow" readOnly value={source} placeholder="Choose a .docx file…" onClick={pickFile} />
                  <Btn icon="folder" onClick={pickFile}>Browse…</Btn>
                </div>
              </Field>
            )}
            <Field label="Topic">
              <input className="field" list="topic-list" value={t} onChange={(e) => setT(e.target.value)} placeholder="Procurement" />
              <datalist id="topic-list">{topics.map((x) => <option key={x.dir} value={x.name} />)}</datalist>
            </Field>
            <Field label="Chapter title">
              <input className="field" autoFocus value={title} onChange={(e) => { setTitle(e.target.value); setErr(""); }} placeholder="GR/IR Clearing" style={{ fontSize: 16 }} />
            </Field>
            {err && !needDrive && <div className="small" style={{ color: "var(--bad)" }}>{err}</div>}
            {needDrive && (
              <div className="callout col" style={{ gap: 8, alignItems: "stretch" }}>
                <div className="row" style={{ gap: 8 }}><Icon name="info" /><b>This file is too big for GitHub (over 50 MB)</b></div>
                <div className="small">Big files are kept in your Google Drive instead, automatically. Install Google Drive for desktop once, sign in with your Google account, then press Import again. Nothing else to set up.</div>
                <div className="row"><Btn primary icon="ext" onClick={() => void api.openUrl(GOOGLE_DRIVE_URL)}>Get Google Drive for desktop</Btn></div>
              </div>
            )}
            <div className="row">
              <Btn onClick={() => (tab.canBack ? tab.back() : tab.nav({ kind: "module", module: "study" }))}>Cancel</Btn>
              <button type="submit" className="btn primary" disabled={busy || !title.trim() || !t.trim() || (mode === "import" && !source)}>
                <WordIcon size={18} />
                {busy ? "Working…" : mode === "import" ? "Import and open in Word" : "Create and open in Word"}
              </button>
            </div>
          </form>
          <div className="small muted" style={{ marginTop: 12 }}>{mode === "import" ? "The whole file is copied into the chapter folder and renamed to the chapter title. From then on it works exactly like a new chapter: opens in Word, syncs, and is searchable." : "That's the only field. No status, tags or links to fill in."}</div>
        </Card>
        <Card title="What happens when you press Create">
          {[
            ["1", mode === "import" ? "Copies your file in" : "Creates the file", <>03-study/{t || "<Topic>"}/{fileName}/<b>{fileName}.docx</b>{mode === "import" ? ", a full copy of the Word file you picked." : ", a blank Word document with the title as its heading."}</>],
            ["2", "Opens it in Microsoft Word", "You write, paste screenshots, draw with the pen and save in Word as usual. The Word file is the master."],
            ["3", "Syncs it to GitHub", "Each time Word saves, the app sees the change and commits and pushes it within a few seconds."],
          ].map(([n, h, d]) => (
            <div key={String(n)} className="row" style={{ alignItems: "flex-start", padding: "10px 0", borderBottom: ".5px solid var(--hair)" }}>
              <Chip tone="acc">{n}</Chip>
              <div>
                <b>{h}</b>
                <div className="small muted">{d}</div>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}
