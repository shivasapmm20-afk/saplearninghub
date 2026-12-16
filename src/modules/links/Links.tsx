// Links repository (spec 9.6): quick add with duplicate warning, grouped by topic or kind.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { str } from "../../lib/fm";
import { recordView, useHub } from "../../store/hub";
import { Icon } from "../../app/icons";
import { Btn, Card, Chip, Empty, errText, Loading, PageHead, rise, Seg, useTab } from "../../app/ui";

const KINDS: [string, string][] = [["help.sap.com", "help.sap.com"], ["community-blog", "SAP Community"], ["video", "Video"], ["sap-for-me", "SAP for Me"], ["other", "Other"]];
const kindLabel = (k: string) => KINDS.find((x) => x[0] === k)?.[1] ?? (k || "Other");

export function Links() {
  const links = useHub((s) => s.data.links);
  const loaded = useHub((s) => s.loaded.links);
  const ensure = useHub((s) => s.ensure);
  const reload = useHub((s) => s.reload);
  const toast = useHub((s) => s.toast);
  const showMenu = useHub((s) => s.showMenu);
  const tab = useTab();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [dup, setDup] = useState<string | null>(null);
  const [group, setGroup] = useState<"topic" | "kind">("topic");
  const [kind, setKind] = useState("");
  useEffect(() => ensure("links"), [ensure]);

  const add = async (allow = false) => {
    if (!url.trim()) return;
    try {
      if (!allow) {
        const d = await api.findLink(url.trim());
        if (d.length) {
          setDup(d[0].title ?? d[0].path);
          return;
        }
      }
      const c = await api.createRecord("link", { url: url.trim(), title: title.trim(), allow_duplicate: allow });
      setUrl("");
      setTitle("");
      setDup(null);
      await reload("links");
      toast("Link saved", "ok", { label: "Edit", run: () => tab.open({ kind: "record", path: c.path, title: title || url, type: "link" }, "tab") });
    } catch (e) {
      toast(errText(e), "bad");
    }
  };

  const shown = links.filter((l) => !kind || str(l.fm, "kind") === kind);
  const groups = new Map<string, typeof links>();
  for (const l of shown) {
    const k = group === "topic" ? str(l.fm, "topic") || "No topic yet" : kindLabel(str(l.fm, "kind"));
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }

  return (
    <>
      <PageHead crumbs={["Links"]} title="Links repository" sub={`${links.length} saved`} />
      <form className="card row rise" style={{ marginBottom: 18 }} onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Icon name="link" />
        <input className="field grow" placeholder="Quick add: paste a URL and press Enter" aria-label="Quick add link" value={url} onChange={(e) => { setUrl(e.target.value); setDup(null); }} />
        <input className="field" style={{ width: 260 }} placeholder="Title (optional)" aria-label="Link title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Btn primary type="submit" disabled={!url.trim()}>Add</Btn>
      </form>
      {dup && (
        <div className="callout" style={{ marginBottom: 14 }}>
          <Icon name="info" />
          <span className="small grow">You already saved this link{dup ? ` as “${dup}”` : ""}.</span>
          <Btn small onClick={() => void add(true)}>Save anyway</Btn>
        </div>
      )}
      <div className="row wrap" style={{ gap: 8, marginBottom: 14 }}>
        <Seg value={group} onChange={setGroup} options={[["topic", "By topic"], ["kind", "By kind"]]} />
        <Chip tone={kind === "" ? "acc" : undefined} onClick={() => setKind("")}>All kinds</Chip>
        {KINDS.map(([k, l]) => <Chip key={k} tone={kind === k ? "acc" : undefined} onClick={() => setKind(kind === k ? "" : k)}>{l}</Chip>)}
      </div>
      {!loaded ? <Loading /> : links.length === 0 ? (
        <Card><Empty icon="link" title="Save your first link" text="Paste a help.sap.com page, a community blog or a video above. Duplicates are flagged." /></Card>
      ) : (
        <div className="g g3">
          {[...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([g, items], i) => (
            <Card key={g} title={g} className="rise" style={rise(i)}>
              {items.map((l) => (
                <div key={l.path} className="listrow" style={{ cursor: "pointer" }} title={str(l.fm, "url")}
                  onClick={() => void api.openUrl(str(l.fm, "url"))}
                  onContextMenu={(e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, [
                    { label: "Open in browser", icon: "ext", run: () => void api.openUrl(str(l.fm, "url")) },
                    { label: "Edit details", icon: "edit", run: () => tab.open(recordView(l), "tab") },
                    { label: "Copy link", icon: "link", run: () => void navigator.clipboard?.writeText(str(l.fm, "url")) },
                  ], str(l.fm, "title")); }}>
                  <Chip>{group === "topic" ? kindLabel(str(l.fm, "kind")) : str(l.fm, "topic") || "—"}</Chip>
                  <span className="small grow trunc">{str(l.fm, "title")}</span>
                  <button className="iconbtn" aria-label="Edit" style={{ width: 28, height: 28 }} onClick={(e) => { e.stopPropagation(); tab.open(recordView(l), "tab"); }}><Icon name="edit" /></button>
                  <Icon name="ext" />
                </div>
              ))}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
