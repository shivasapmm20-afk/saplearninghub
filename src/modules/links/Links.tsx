// Links repository (spec 9.6): quick add with duplicate warning; one full-width
// toolbar (search in title, address, topic and notes; kind; sort; date) over a
// dense table, so many links fit on screen without scrolling.
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { list, str } from "../../lib/fm";
import { shortDate } from "../../lib/dates";
import { recordView, useHub } from "../../store/hub";
import { Icon } from "../../app/icons";
import { binRecord, Btn, Card, Chip, Empty, errText, Loading, PageHead, Seg, useTab } from "../../app/ui";
import { DateFilterBar, dateBounds, inRange, NO_DATE_FILTER, SortSelect, type DateFilter } from "../../app/ListTools";
import type { Rec } from "../../lib/records";

export const LINK_KINDS: [string, string][] = [
  ["help.sap.com", "help.sap.com"],
  ["community-blog", "SAP Community"],
  ["video", "Video"],
  ["sap-for-me", "SAP for Me"],
  ["press-book", "Press Book"],
  ["other", "Other"],
];
const kindLabel = (k: string) => LINK_KINDS.find((x) => x[0] === k)?.[1] ?? (k || "Other");
type Sort = "new" | "old" | "az" | "za" | "site";
type Group = "none" | "topic" | "kind";

function domain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\//, "").split("/")[0];
  }
}
const added = (l: Rec) => str(l.fm, "created").slice(0, 10);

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
  const [newKind, setNewKind] = useState("");
  const [dup, setDup] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [sort, setSort] = useState<Sort>("new");
  const [group, setGroup] = useState<Group>("none");
  const [dates, setDates] = useState<DateFilter>(NO_DATE_FILTER);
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
      if (newKind) await api.setFields(c.path, { kind: newKind });
      setUrl("");
      setTitle("");
      setDup(null);
      await reload("links");
      toast("Link saved", "ok", { label: "Edit", run: () => tab.open({ kind: "record", path: c.path, title: title || url, type: "link" }, "tab") });
    } catch (e) {
      toast(errText(e), "bad");
    }
  };

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of links) m.set(str(l.fm, "kind") || "other", (m.get(str(l.fm, "kind") || "other") ?? 0) + 1);
    return m;
  }, [links]);

  const bounds = dateBounds(dates);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = links
    .filter((l) => !kind || (str(l.fm, "kind") || "other") === kind)
    .filter((l) => inRange(added(l), bounds))
    .filter((l) => {
      if (!words.length) return true;
      // the address is split into words too, so "valuation" finds .../valuation-class-...
      const u = str(l.fm, "url");
      const hay = `${str(l.fm, "title")} ${u} ${decodeURIComponent(u).replace(/[/_\-.?=&#:+%]/g, " ")} ${str(l.fm, "topic")} ${str(l.fm, "why")} ${list(l.fm, "tags").join(" ")} ${kindLabel(str(l.fm, "kind"))}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => {
      const ta = str(a.fm, "title") || str(a.fm, "url");
      const tb = str(b.fm, "title") || str(b.fm, "url");
      switch (sort) {
        case "new": return added(b).localeCompare(added(a)) || ta.localeCompare(tb);
        case "old": return added(a).localeCompare(added(b)) || ta.localeCompare(tb);
        case "az": return ta.localeCompare(tb, undefined, { sensitivity: "base" });
        case "za": return tb.localeCompare(ta, undefined, { sensitivity: "base" });
        case "site": return domain(str(a.fm, "url")).localeCompare(domain(str(b.fm, "url"))) || ta.localeCompare(tb);
      }
    });

  const groups: [string, Rec[]][] = group === "none"
    ? [["", rows]]
    : [...rows.reduce((m, l) => {
        const k = group === "topic" ? str(l.fm, "topic") || "No topic yet" : kindLabel(str(l.fm, "kind"));
        return m.set(k, [...(m.get(k) ?? []), l]);
      }, new Map<string, Rec[]>()).entries()].sort((a, b) => a[0].localeCompare(b[0]));

  const menu = (l: Rec) => (e: React.MouseEvent) => {
    e.preventDefault();
    showMenu(e.clientX, e.clientY, [
      { label: "Open in browser", icon: "ext", run: () => void api.openUrl(str(l.fm, "url")) },
      { label: "Edit details", icon: "edit", run: () => tab.open(recordView(l), "tab") },
      { label: "Copy link", icon: "link", run: () => void navigator.clipboard?.writeText(str(l.fm, "url")) },
      { divider: true },
      { label: "Move to bin", icon: "trash", danger: true, run: () => void binRecord(l.path, str(l.fm, "title") || "link") },
    ], str(l.fm, "title"));
  };
  const filtered = !!(q || kind || dates.preset !== "all");

  return (
    <>
      <PageHead crumbs={["Links"]} title="Links repository" sub={`${links.length} saved${filtered ? ` · ${rows.length} shown` : ""}`} />
      <form className="card row rise" style={{ marginBottom: 12, padding: "10px 14px" }} onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Icon name="link" />
        <input className="field grow" placeholder="Quick add: paste a URL and press Enter" aria-label="Quick add link" value={url} onChange={(e) => { setUrl(e.target.value); setDup(null); }} />
        <input className="field" style={{ width: 240 }} placeholder="Title (optional)" aria-label="Link title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <select className="field" style={{ width: 160 }} aria-label="Category" value={newKind} onChange={(e) => setNewKind(e.target.value)}>
          <option value="">Category: auto</option>
          {LINK_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <Btn primary type="submit" disabled={!url.trim()}>Add</Btn>
      </form>
      {dup && (
        <div className="callout" style={{ marginBottom: 12 }}>
          <Icon name="info" />
          <span className="small grow">You already saved this link{dup ? ` as “${dup}”` : ""}.</span>
          <Btn small onClick={() => void add(true)}>Save anyway</Btn>
        </div>
      )}
      <div className="card listtools">
        <div className="row" style={{ gap: 10 }}>
          <div className="searchbox grow">
            <Icon name="search" />
            <input placeholder="Search title, words in the link, topic, notes…" aria-label="Search links" value={q} onChange={(e) => setQ(e.target.value)} />
            {q && <button className="iconbtn" aria-label="Clear search" style={{ width: 24, height: 24 }} onClick={() => setQ("")}><Icon name="x" /></button>}
          </div>
          <DateFilterBar value={dates} onChange={setDates} />
          <SortSelect value={sort} onChange={setSort} options={[["new", "Newest first"], ["old", "Oldest first"], ["az", "Title A–Z"], ["za", "Title Z–A"], ["site", "Website"]]} />
          <Seg value={group} onChange={setGroup} label="Group" options={[["none", "List"], ["topic", "By topic"], ["kind", "By category"]]} />
        </div>
        <div className="row kindbar">
          <Chip tone={kind === "" ? "acc" : undefined} onClick={() => setKind("")}>All · {links.length}</Chip>
          {LINK_KINDS.map(([k, l]) => <Chip key={k} tone={kind === k ? "acc" : undefined} onClick={() => setKind(kind === k ? "" : k)}>{l} · {counts.get(k) ?? 0}</Chip>)}
          {filtered && <button className="linkbtn small" onClick={() => { setQ(""); setKind(""); setDates(NO_DATE_FILTER); }}>Clear filters</button>}
        </div>
      </div>
      {!loaded ? <Loading /> : links.length === 0 ? (
        <Card><Empty icon="link" title="Save your first link" text="Paste a help.sap.com page, a community blog, a press book or a video above. Duplicates are flagged." /></Card>
      ) : (
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table className="t dense linktable">
            <thead>
              <tr><th>Title</th><th style={{ width: 140 }}>Category</th><th style={{ width: 180 }}>Topic</th><th style={{ width: 110 }}>Added</th><th style={{ width: 120 }} /></tr>
            </thead>
            <tbody>
              {groups.map(([g, items]) => [
                g && <tr key={`g-${g}`} className="grouprow"><td colSpan={5}>{g} <span className="muted">· {items.length}</span></td></tr>,
                ...items.map((l) => {
                  const u = str(l.fm, "url");
                  return (
                    <tr key={l.path} className="clickrow" title={u} onClick={() => void api.openUrl(u)} onContextMenu={menu(l)}>
                      <td>
                        <div className="trunc" style={{ fontWeight: 500 }}>{str(l.fm, "title") || u}</div>
                        <div className="tiny muted trunc">{domain(u)}{str(l.fm, "why") ? ` · ${str(l.fm, "why")}` : ""}</div>
                      </td>
                      <td><Chip tone={str(l.fm, "kind") === "press-book" ? "acc" : undefined}>{kindLabel(str(l.fm, "kind"))}</Chip></td>
                      <td className="small"><div className="trunc">{str(l.fm, "topic") || <span className="muted">—</span>}</div></td>
                      <td className="small muted" style={{ whiteSpace: "nowrap" }}>{shortDate(added(l))}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <button className="iconbtn rowact" aria-label="Edit" title="Edit" onClick={(e) => { e.stopPropagation(); tab.open(recordView(l), "tab"); }}><Icon name="edit" /></button>
                        <button className="iconbtn rowact" aria-label="Copy link" title="Copy link" onClick={(e) => { e.stopPropagation(); void navigator.clipboard?.writeText(u); toast("Link copied", "ok"); }}><Icon name="link" /></button>
                        <button className="iconbtn rowact" aria-label="Move to bin" title="Move to bin" onClick={(e) => { e.stopPropagation(); void binRecord(l.path, str(l.fm, "title") || "link"); }}><Icon name="trash" /></button>
                      </td>
                    </tr>
                  );
                }),
              ])}
              {rows.length === 0 && <tr><td colSpan={5} className="muted small" style={{ padding: 20 }}>No links match. Try fewer words or clear the filters.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
