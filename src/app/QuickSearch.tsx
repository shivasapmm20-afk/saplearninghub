// Ctrl+K quick search popup (spec 10). Enter opens in a new tab, Ctrl+Enter in
// split view, Shift+Enter opens the full Search app with the same query.
import { useEffect, useRef, useState } from "react";
import { api, highlightParts } from "../lib/api";
import type { SearchResult } from "../lib/types";
import { moduleView, useHub } from "../store/hub";
import { Icon, WordIcon } from "./icons";
import { kindMeta, viewForPath } from "./hits";
import { Spinner } from "./ui";

export function Highlighted({ text, ranges }: { text: string; ranges: [number, number][] }) {
  return (
    <>
      {highlightParts(text, ranges).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  );
}

export const searchHandoff = { query: "" };

export function QuickSearch({ onOpen }: { onOpen: () => void }) {
  const close = () => useHub.getState().setQuickSearch(false);
  const open = useHub((s) => s.open);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<string | null>(null);
  const [res, setRes] = useState<SearchResult | null>(null);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const docs = useHub((s) => s.searchDocs);

  useEffect(() => {
    const t = setTimeout(() => {
      if (!q.trim()) {
        setRes(null);
        return;
      }
      setBusy(true);
      api
        .search(q, kind ? { kinds: [kind] } : {}, 0, 30)
        .then((r) => {
          setRes(r);
          setSel(0);
        })
        .catch(() => setRes(null))
        .finally(() => setBusy(false));
    }, 90);
    return () => clearTimeout(t);
  }, [q, kind]);

  useEffect(() => {
    list.current?.querySelector(".res.on")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const go = (i: number, mode: "tab" | "split") => {
    const h = res?.hits[i];
    if (!h) return;
    open(viewForPath(h.path, h.kind, h.title), mode);
    close();
    onOpen();
  };
  const full = () => {
    searchHandoff.query = q;
    open(moduleView("search"), "tab");
    useHub.setState((s) => ({ fsTick: s.fsTick + 1 }));
    close();
    onOpen();
  };

  const kinds = res ? Object.entries(res.facets.kind).sort((a, b) => b[1] - a[1]) : [];

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette" role="dialog" aria-label="Quick search">
        <div className="in">
          <Icon name="search" />
          <input
            autoFocus
            className="grow paletteinput"
            placeholder="Search chapters, text inside Word, SAP Notes, questions…"
            aria-label="Search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
              else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, (res?.hits.length ?? 1) - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              else if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); full(); }
              else if (e.key === "Enter") { e.preventDefault(); go(sel, e.ctrlKey || e.metaKey ? "split" : "tab"); }
            }}
          />
          {busy && <Spinner />}
          <kbd>Esc</kbd>
        </div>
        {res && (
          <div className="row wrap" style={{ padding: "10px 18px", gap: 6, borderBottom: ".5px solid var(--hair)" }}>
            <button className={`chip ${kind === null ? "acc" : ""}`} onClick={() => setKind(null)}>All {kind === null ? res.total : ""}</button>
            {kinds.map(([k, n]) => (
              <button key={k} className={`chip ${kind === k ? "acc" : ""}`} onClick={() => setKind(kind === k ? null : k)}>{kindMeta(k)[0]} {n}</button>
            ))}
            <span className="grow" />
            <span className="tiny muted">{res.took_ms} ms{docs ? ` · ${docs.toLocaleString()} files` : ""}</span>
          </div>
        )}
        <div className="palettelist" ref={list}>
          {!q.trim() && <div className="muted small" style={{ padding: "18px" }}>Type to search everything you have learnt: chapter text inside Word files, SAP Note numbers, t-codes like MR11, questions, links and books.</div>}
          {res && res.hits.length === 0 && <div className="muted small" style={{ padding: 18 }}>No matches for “{q}”.</div>}
          {res?.hits.map((h, i) => {
            const [, short, icon] = kindMeta(h.kind);
            return (
              <div key={h.path} className={`res ${i === sel ? "on" : ""}`} onMouseEnter={() => setSel(i)} onClick={(e) => go(i, e.ctrlKey || e.metaKey ? "split" : "tab")} style={{ cursor: "pointer" }}>
                <div className="ti">{h.kind === "chapter" ? <WordIcon size={22} /> : <Icon name={icon} />}</div>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <b className="trunc">{h.title}</b>
                    <span className="chip">{short}</span>
                  </div>
                  <div className="tiny muted">{h.breadcrumb.join(" › ")}</div>
                  <div className="small trunc2" style={{ marginTop: 3 }}><Highlighted text={h.snippet} ranges={h.highlights} /></div>
                </div>
                {i === sel && <kbd>Enter</kbd>}
              </div>
            );
          })}
        </div>
        <div className="row tiny muted" style={{ padding: "10px 18px", borderTop: ".5px solid var(--hair)", gap: 14 }}>
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>Enter</kbd> open in new tab</span>
          <span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> open in split</span>
          <button className="linkbtn" style={{ marginLeft: "auto" }} onClick={full}>Open full search with filters <kbd>Shift</kbd>+<kbd>Enter</kbd></button>
        </div>
      </div>
    </div>
  );
}
