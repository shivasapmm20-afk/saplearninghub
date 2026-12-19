// Full Search app (spec 10 + agreed change): drill-down facets, active filter
// chips, highlighted results, preview pane, keyboard navigation, saved searches.
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { addDays, ymd } from "../../lib/dates";
import { plain } from "../../lib/md";
import type { SearchFilters, SearchHit, SearchResult } from "../../lib/types";
import { useHub } from "../../store/hub";
import { Icon, WordIcon } from "../../app/icons";
import { kindMeta, viewForPath } from "../../app/hits";
import { Highlighted, searchHandoff } from "../../app/QuickSearch";
import { Btn, Seg, Spinner, useTab } from "../../app/ui";
import { openInWord } from "../study/StudyHome";
import { DocMatches, matchesOf, Where } from "../../app/DocMatches";

type DateRange = "any" | "7" | "30" | "365";
const SAVED_KEY = "hub.savedSearches";

/** Pull `type:note tcode:MR11 comp:MM-IM topic:Procurement` tokens out of the query. */
export function parseQuery(q: string): { text: string; kinds: string[]; tcode?: string; component?: string; topic?: string } {
  const kinds: string[] = [];
  let tcode: string | undefined;
  let component: string | undefined;
  let topic: string | undefined;
  const words = q.split(/\s+/).filter((w) => {
    const m = /^(type|tcode|comp|topic):(.+)$/i.exec(w);
    if (!m) return true;
    const k = m[1].toLowerCase();
    if (k === "type") kinds.push(m[2].toLowerCase());
    if (k === "tcode") tcode = m[2].toUpperCase();
    if (k === "comp") component = m[2].toUpperCase();
    if (k === "topic") topic = m[2].replace(/_/g, " ");
    return false;
  });
  return { text: words.join(" "), kinds, tcode, component, topic };
}

function Preview({ hit, query }: { hit: SearchHit | undefined; query: string }) {
  const tab = useTab();
  const [body, setBody] = useState<string | null>(null);
  useEffect(() => {
    setBody(null);
    if (!hit || hit.path.endsWith(".docx")) return;
    api.readFile(hit.path).then((d) => setBody(d.body)).catch(() => setBody(null));
  }, [hit]);
  if (!hit) return <div className="muted" style={{ padding: 40, textAlign: "center" }}>No results. Try fewer filters.</div>;
  const [long, , icon] = kindMeta(hit.kind);
  const v = viewForPath(hit.path, hit.kind, hit.title);
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  const text = body ? plain(body, 900) : "";
  const ranges: [number, number][] = [];
  for (const w of words) {
    let i = text.toLowerCase().indexOf(w);
    while (i >= 0 && ranges.length < 60) {
      ranges.push([i, i + w.length]);
      i = text.toLowerCase().indexOf(w, i + w.length);
    }
  }
  return (
    <div className="rise" key={hit.path}>
      <div className="row" style={{ gap: 8 }}>
        {hit.kind === "chapter" ? <WordIcon size={34} /> : <div className="ti big"><Icon name={icon} /></div>}
        <div style={{ minWidth: 0 }}>
          <div className="tiny muted">{hit.breadcrumb.join(" › ")}</div>
          <div style={{ fontWeight: 700, fontSize: 17 }}>{hit.title}</div>
        </div>
      </div>
      <div className="row wrap" style={{ gap: 6, margin: "12px 0" }}><span className="chip acc">{long}</span></div>
      {matchesOf(hit).length > 0 ? (
        <>
          <div className="tiny muted" style={{ fontWeight: 700, letterSpacing: 0.3 }}>
            FOUND IN {matchesOf(hit).length} PLACE{matchesOf(hit).length === 1 ? "" : "S"}{hit.kind === "chapter" ? " INSIDE THE WORD DOCUMENT" : ""}
          </div>
          <DocMatches hit={hit} onOpen={() => (hit.kind === "chapter" ? void openInWord(hit.path) : tab.open(v, "tab"))} />
        </>
      ) : (
        <div className="pv"><Highlighted text={hit.snippet} ranges={hit.highlights} /></div>
      )}
      {text && <div className="pv" style={{ marginTop: 10, maxHeight: 280, overflow: "auto", background: "transparent", padding: 0 }}><Highlighted text={text} ranges={ranges} /></div>}
      <div className="tiny muted" style={{ marginTop: 10 }}>{hit.path}{hit.kind === "chapter" ? " · text indexed from Word" : ""}</div>
      <div className="row wrap" style={{ marginTop: 16, gap: 8 }}>
        {hit.kind === "chapter" ? (
          <button className="btn primary" onClick={() => void openInWord(hit.path)}><WordIcon size={16} />Open in Word</button>
        ) : (
          <Btn primary icon="arrow" onClick={() => tab.open(v, "tab")}>Open</Btn>
        )}
        <Btn icon="plus" onClick={() => tab.open(v, "background")}>Open in new tab</Btn>
        <Btn icon="split" onClick={() => tab.open(v, "split")}>Split</Btn>
      </div>
    </div>
  );
}

export function SearchApp() {
  const tab = useTab();
  const fsTick = useHub((s) => s.fsTick);
  const docs = useHub((s) => s.searchDocs);
  const toast = useHub((s) => s.toast);
  const [q, setQ] = useState(() => searchHandoff.query || "");
  const [kinds, setKinds] = useState<string[]>([]);
  const [topic, setTopic] = useState("");
  const [comp, setComp] = useState("");
  const [tcode, setTcode] = useState("");
  const [date, setDate] = useState<DateRange>("any");
  const [sort, setSort] = useState<"rel" | "new">("rel");
  const [res, setRes] = useState<SearchResult | null>(null);
  const [base, setBase] = useState<SearchResult | null>(null);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(SAVED_KEY) ?? "null") ?? ["OBYC", "type:note comp:MM-IV-LIV", "tcode:MR11"];
    } catch {
      return [];
    }
  });
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // handoff from Ctrl+K "Open full search"
  useEffect(() => {
    if (searchHandoff.query) {
      setQ(searchHandoff.query);
      searchHandoff.query = "";
    }
  }, [fsTick]);

  const parsed = useMemo(() => parseQuery(q), [q]);
  const filters: SearchFilters = useMemo(() => {
    const f: SearchFilters = {};
    const ks = [...kinds, ...parsed.kinds];
    if (ks.length) f.kinds = ks;
    if (topic || parsed.topic) f.topic = topic || parsed.topic;
    if (comp || parsed.component) f.component = comp || parsed.component;
    if (tcode || parsed.tcode) f.tcode = tcode || parsed.tcode;
    if (date !== "any") f.from = ymd(addDays(new Date(), -Number(date)));
    return f;
  }, [kinds, topic, comp, tcode, date, parsed]);

  useEffect(() => {
    const t = setTimeout(() => {
      setBusy(true);
      const { kinds: _k, ...noKind } = filters;
      void _k;
      Promise.all([api.search(parsed.text, filters, 0, 100), api.search(parsed.text, noKind, 0, 1)])
        .then(([r, b]) => {
          setRes(r);
          setBase(b);
          setSel((s) => Math.min(s, Math.max(0, r.hits.length - 1)));
        })
        .catch(() => setRes(null))
        .finally(() => setBusy(false));
    }, 110);
    return () => clearTimeout(t);
  }, [parsed.text, filters, fsTick]);

  const hits = useMemo(() => {
    const h = res?.hits ?? [];
    return sort === "new" ? [...h].sort((a, b) => b.path.localeCompare(a.path)) : h;
  }, [res, sort]);

  useEffect(() => {
    list.current?.querySelector(".sres.on")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  useEffect(() => {
    if (!tab.visible) return;
    const k = (e: KeyboardEvent) => {
      const typing = document.activeElement === input.current;
      const other = !typing && ["INPUT", "TEXTAREA", "SELECT"].includes((document.activeElement as HTMLElement)?.tagName);
      if (other || useHub.getState().quickSearch) return;
      if (e.key === "/" && !typing) { e.preventDefault(); input.current?.focus(); input.current?.select(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
      else if (e.key === "Enter" && hits[sel]) {
        e.preventDefault();
        const h = hits[sel];
        if (e.ctrlKey || e.metaKey) tab.open(viewForPath(h.path, h.kind, h.title), "background");
        else if (h.kind === "chapter") void openInWord(h.path);
        else tab.open(viewForPath(h.path, h.kind, h.title), "tab");
      } else if (e.key === "Escape" && typing) { setQ(""); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [tab, hits, sel]);

  const toggleKind = (k: string) => { setKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k]); setSel(0); };
  const kindFacet = base?.facets.kind ?? {};
  const allKinds = Object.keys({ chapter: 1, note: 1, question: 1, task: 1, link: 1, book: 1, syllabus: 1, goal: 1, ...kindFacet });
  const topics = Object.entries(res?.facets.topic ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 14);
  const comps = Object.entries(res?.facets.component ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const tcodes = Object.entries(res?.facets.tcode ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 18);
  const chapterHits = topic ? hits.filter((h) => h.kind === "chapter") : [];

  const chips: [string, () => void][] = [
    ...kinds.map((k) => [`type: ${kindMeta(k)[0]}`, () => setKinds(kinds.filter((x) => x !== k))] as [string, () => void]),
    ...(topic ? [[`topic: ${topic}`, () => setTopic("")] as [string, () => void]] : []),
    ...(comp ? [[`component: ${comp}`, () => setComp("")] as [string, () => void]] : []),
    ...(tcode ? [[`t-code: ${tcode}`, () => setTcode("")] as [string, () => void]] : []),
    ...(date !== "any" ? [[`last ${date} days`, () => setDate("any")] as [string, () => void]] : []),
  ];

  const saveSearch = () => {
    if (!q.trim() || saved.includes(q.trim())) return;
    const next = [...saved, q.trim()];
    setSaved(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
    toast("Search saved", "ok");
  };

  return (
    <div className="sapp">
      <div className="sbar">
        <Icon name="search" />
        <input ref={input} value={q} aria-label="Search everything" placeholder="Search everything you have learnt…" onChange={(e) => { setQ(e.target.value); setSel(0); }} autoComplete="off" autoFocus />
        {busy && <Spinner />}
        <span className="tiny muted">{res ? `${res.total} result${res.total === 1 ? "" : "s"} · ${res.took_ms} ms${docs ? ` · ${docs.toLocaleString()} files` : ""}` : ""}</span>
        <Seg value={sort} onChange={setSort} options={[["rel", "Relevance"], ["new", "Newest"]]} />
      </div>
      <div className="row wrap" style={{ gap: 6, margin: "10px 0 4px", minHeight: 26 }}>
        {chips.map(([l, f]) => <button key={l} className="chip acc clickable" onClick={f}>{l} <Icon name="x" /></button>)}
        {chips.length > 0 && <button className="chip clickable" onClick={() => { setKinds([]); setTopic(""); setComp(""); setTcode(""); setDate("any"); }}>Clear all</button>}
      </div>
      <div className="row wrap tiny muted" style={{ gap: 14, marginBottom: 12 }}>
        <span>Try <code>type:note</code> <code>tcode:MR11</code> <code>comp:MM-IM</code></span>
        <span><kbd>/</kbd> focus</span><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> new tab</span><span><kbd>Esc</kbd> clear</span>
      </div>
      <div className="sgrid">
        <aside className="card" style={{ padding: 14 }}>
          <div className="facet">
            <div className="fh">Type</div>
            {allKinds.map((k) => {
              const n = kindFacet[k] ?? 0;
              return (
                <label key={k} className={`fopt ${n ? "" : "dim"}`}>
                  <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggleKind(k)} />
                  <Icon name={kindMeta(k)[2]} />
                  <span className="grow">{kindMeta(k)[0]}</span>
                  <span className="fc">{n}</span>
                </label>
              );
            })}
          </div>
          {topics.length > 0 && (
            <div className="facet">
              <div className="fh">Topic › Chapter</div>
              {topics.map(([t, n]) => (
                <div key={t}>
                  <button className={`fopt ${topic === t ? "on" : ""}`} onClick={() => { setTopic(topic === t ? "" : t); setSel(0); }}>
                    <Icon name={topic === t ? "chevd" : "chev"} />
                    <span className="grow">{t}</span>
                    <span className="fc">{n}</span>
                  </button>
                  {topic === t && chapterHits.map((h) => (
                    <button key={h.path} className="fsub" onClick={() => setSel(hits.indexOf(h))}><WordIcon size={16} /> {h.title}</button>
                  ))}
                </div>
              ))}
            </div>
          )}
          {comps.length > 0 && (
            <div className="facet">
              <div className="fh">Component</div>
              <div className="row wrap" style={{ gap: 6 }}>{comps.map(([c, n]) => <button key={c} className={`chip clickable ${comp === c ? "acc" : ""}`} onClick={() => setComp(comp === c ? "" : c)}>{c} · {n}</button>)}</div>
            </div>
          )}
          {tcodes.length > 0 && (
            <div className="facet">
              <div className="fh">T-code</div>
              <div className="row wrap" style={{ gap: 6 }}>{tcodes.map(([c]) => <button key={c} className={`chip clickable ${tcode === c ? "acc" : ""}`} onClick={() => setTcode(tcode === c ? "" : c)}>{c}</button>)}</div>
            </div>
          )}
          <div className="facet">
            <div className="fh">Date</div>
            <Seg value={date} onChange={setDate} options={[["any", "Any"], ["7", "7 days"], ["30", "30 days"], ["365", "Year"]]} />
          </div>
        </aside>
        <div className="card" style={{ padding: 6, maxHeight: "calc(100vh - 250px)", overflow: "auto" }} ref={list}>
          {!res && !busy && <div className="muted" style={{ padding: 30 }}>Type to search, or browse with the filters.</div>}
          {res && hits.length === 0 && <div className="muted" style={{ padding: 30 }}>No matches for “{q}”.</div>}
          {hits.map((h, i) => {
            const [, short, icon] = kindMeta(h.kind);
            const v = viewForPath(h.path, h.kind, h.title);
            return (
              <div key={h.path} className={`sres ${i === sel ? "on" : ""}`} onClick={() => setSel(i)} onDoubleClick={() => (h.kind === "chapter" ? void openInWord(h.path) : tab.open(v, "tab"))} onAuxClick={(e) => e.button === 1 && tab.open(v, "background")}>
                <div className="ti">{h.kind === "chapter" ? <WordIcon size={22} /> : <Icon name={icon} />}</div>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <b className="trunc">{h.title}</b>
                    <span className="chip" style={{ fontSize: 11, whiteSpace: "nowrap" }}>{short}</span>
                  </div>
                  <div className="tiny muted">{h.breadcrumb.join(" › ")}{matchesOf(h).length > 1 ? ` · ${matchesOf(h).length} matches inside` : ""}</div>
                  {(h.section || h.page) && <div style={{ marginTop: 3 }}><Where m={{ section: h.section ?? null, page: h.page ?? null }} /></div>}
                  <div className="small trunc2" style={{ marginTop: 3 }}><Highlighted text={h.snippet} ranges={h.highlights} /></div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="card" style={{ padding: 20 }}>
          <Preview hit={hits[sel]} query={parsed.text} />
        </div>
      </div>
      <div className="row wrap small" style={{ gap: 8, marginTop: 14 }}>
        <span className="muted">Saved searches:</span>
        {saved.map((s) => (
          <button key={s} className="chip clickable" onClick={() => setQ(s)} onContextMenu={(e) => { e.preventDefault(); const n = saved.filter((x) => x !== s); setSaved(n); localStorage.setItem(SAVED_KEY, JSON.stringify(n)); }} title="Right-click to remove">{s}</button>
        ))}
        <button className="chip clickable" onClick={saveSearch} disabled={!q.trim()}><Icon name="plus" />Save this search</button>
      </div>
    </div>
  );
}
