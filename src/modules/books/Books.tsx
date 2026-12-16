// Books (spec 9.9): classified folders like a drive, covers grid or list, add / new folder.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { str, titleCase } from "../../lib/fm";
import { recordView, useHub } from "../../store/hub";
import { Icon } from "../../app/icons";
import { binRecord, Btn, Card, Chip, Empty, errText, Field, Loading, Modal, PageHead, rise, Seg, useOpener, useTab } from "../../app/ui";
import type { Rec } from "../../lib/records";

const COVERS = ["#0f8b8d", "#6b4fbb", "#d9622b", "#2e8540", "#c2185b", "#455a64", "#0a6ed1", "#8e6c00"];
const tone = (s: string) => (s === "done" ? "ok" : s === "reading" ? "info" : undefined);
const label = (s: string) => (s === "to-read" ? "To read" : s ? s[0].toUpperCase() + s.slice(1) : "To read");

function openBook(b: Rec) {
  const f = str(b.fm, "file");
  if (!f) return useHub.getState().toast("Add a file or cloud link on the book card first", "info");
  if (/^https?:/.test(f)) void api.openUrl(f);
  else void api.openExternal(`${b.path.slice(0, b.path.lastIndexOf("/"))}/${f}`);
}

function AddModal({ kind, folder, onClose }: { kind: "book" | "folder"; folder: string; onClose: () => void }) {
  const [v, setV] = useState("");
  const [err, setErr] = useState("");
  const tab = useTab();
  const rel = folder.replace(/^08-books\/?/, "");
  const go = async () => {
    try {
      if (kind === "book") {
        const c = await api.createRecord("book", { title: v.trim(), category: rel });
        await useHub.getState().reload("books");
        onClose();
        tab.open({ kind: "record", path: c.path, title: v.trim(), type: "book" }, "tab");
      } else {
        await api.createRecord("book_category", { category: rel ? `${rel}/${v.trim()}` : v.trim() });
        await useHub.getState().reload("books");
        onClose();
      }
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal title={kind === "book" ? "Add book" : "New folder"} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary icon="plus" disabled={!v.trim()} onClick={go}>{kind === "book" ? "Add book" : "Create folder"}</Btn></>}>
      <Field label={kind === "book" ? "Title" : "Folder name"} hint={rel ? `Inside ${rel.split("/").map(titleCase).join(" › ")}` : "At the top level"}>
        <input className="field" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && v.trim() && go()} placeholder={kind === "book" ? "Materials Management with SAP S/4HANA" : "Configuration"} />
      </Field>
      {err && <div className="small" style={{ color: "var(--bad)", marginTop: 8 }}>{err}</div>}
    </Modal>
  );
}

export function Books() {
  const books = useHub((s) => s.data.books);
  const dirs = useHub((s) => s.data.bookDirs);
  const loaded = useHub((s) => s.loaded.books);
  const ensure = useHub((s) => s.ensure);
  const opener = useOpener();
  const [folder, setFolder] = useState("08-books");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [modal, setModal] = useState<"book" | "folder" | null>(null);
  useEffect(() => ensure("books"), [ensure]);

  const inFolder = books.filter((b) => folder === "08-books" || b.path.startsWith(`${folder}/`));
  const tree = [...dirs].sort();
  const count = (d: string) => books.filter((b) => b.path.startsWith(`${d}/`)).length;
  const crumbs = ["Books", ...folder.split("/").slice(1).map(titleCase)];

  return (
    <>
      <PageHead crumbs={crumbs} title="Books" sub={`${books.length} book${books.length === 1 ? "" : "s"} · files up to 20 MB can live next to the card; bigger ones stay in Google Drive or OneDrive`}>
        <Seg value={view} onChange={setView} label="View" options={[["grid", <Icon key="g" name="grid" />], ["list", <Icon key="l" name="list" />]]} />
        <Btn icon="folder" onClick={() => setModal("folder")}>New folder</Btn>
        <Btn primary icon="plus" onClick={() => setModal("book")}>Add book</Btn>
      </PageHead>
      <div className="g" style={{ gridTemplateColumns: "240px minmax(0,1fr)", alignItems: "start" }}>
        <div className="card" style={{ padding: 8 }}>
          <button className={`folder fbtn ${folder === "08-books" ? "on" : ""}`} onClick={() => setFolder("08-books")}>
            <Icon name="library" /><span className="grow small" style={{ fontWeight: 600 }}>All books</span><span className="tiny muted">{books.length}</span>
          </button>
          {tree.map((d) => {
            const depth = d.split("/").length - 2;
            return (
              <button key={d} className={`folder fbtn ${folder === d ? "on" : ""}`} style={{ paddingLeft: 14 + depth * 18 }} onClick={() => setFolder(d)} onContextMenu={(e) => { e.preventDefault(); useHub.getState().showMenu(e.clientX, e.clientY, [{ label: "Open folder", icon: "arrow", run: () => setFolder(d) }, { label: "Show in Explorer", icon: "folder", run: () => void api.revealInExplorer(d) }, { divider: true }, { label: "Move folder to bin", icon: "trash", danger: true, run: () => { if (folder.startsWith(d)) setFolder("08-books"); void binRecord(d, `folder ${titleCase(d.split("/").pop()!)} (${count(d)} book${count(d) === 1 ? "" : "s"})`); } }], titleCase(d.split("/").pop()!)); }}>
                <Icon name="folder" /><span className="grow small trunc" style={{ fontWeight: 500 }}>{titleCase(d.split("/").pop()!)}</span><span className="tiny muted">{count(d)}</span>
              </button>
            );
          })}
        </div>
        <div>
          {!loaded ? <Loading /> : inFolder.length === 0 ? (
            <Card><Empty icon="library" title="No books here yet" text="Add a book card with its author, edition and a link to the PDF in your cloud drive." action={<Btn primary icon="plus" onClick={() => setModal("book")}>Add book</Btn>} /></Card>
          ) : view === "grid" ? (
            <div className="g" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(160px,1fr))" }}>
              {inFolder.map((b, i) => {
                const c = COVERS[(str(b.fm, "title").length + i) % COVERS.length];
                const v = recordView(b);
                return (
                  <div key={b.path} className="col bookcard rise" style={{ gap: 8, ...rise(i) }} onContextMenu={opener.menu(v, str(b.fm, "title"))}>
                    <div className="cover" style={{ background: `linear-gradient(160deg,${c},color-mix(in srgb,${c} 60%,#000))`, cursor: "pointer" }} onClick={opener.click(v)} onDoubleClick={() => openBook(b)}>
                      <span className="tiny" style={{ opacity: 0.8 }}><Icon name="book" /></span>
                      <span>{str(b.fm, "title")}</span>
                    </div>
                    <div className="row"><Chip tone={tone(str(b.fm, "status"))}>{label(str(b.fm, "status"))}</Chip><span className="grow" /><button className="iconbtn" aria-label="Open book" title="Open book" style={{ width: 28, height: 28 }} onClick={() => openBook(b)}><Icon name="ext" /></button></div>
                    <div className="tiny muted trunc">{str(b.fm, "author") || titleCase(str(b.fm, "category").split("/").pop() || "")}{b.fm.size_mb ? ` · ${b.fm.size_mb} MB` : ""}</div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="card" style={{ padding: 0 }}>
              <table className="t">
                <thead><tr><th>Title</th><th>Author</th><th>Folder</th><th>Status</th><th>Size</th><th /></tr></thead>
                <tbody>
                  {inFolder.map((b) => (
                    <tr key={b.path} style={{ cursor: "pointer" }} onClick={opener.click(recordView(b))}>
                      <td style={{ fontWeight: 500 }}>{str(b.fm, "title")}</td>
                      <td className="small">{str(b.fm, "author")}</td>
                      <td className="small muted">{str(b.fm, "category").split("/").map(titleCase).join(" › ")}</td>
                      <td><Chip tone={tone(str(b.fm, "status"))}>{label(str(b.fm, "status"))}</Chip></td>
                      <td className="small muted">{b.fm.size_mb ? `${b.fm.size_mb} MB` : ""}</td>
                      <td><Btn small icon="ext" onClick={(e) => { e.stopPropagation(); openBook(b); }}>Open</Btn></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {modal && <AddModal kind={modal} folder={folder} onClose={() => setModal(null)} />}
    </>
  );
}
