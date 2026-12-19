// Places inside a document where the searched words occur: the section heading
// each one sits under, its approximate page (Word files that store page breaks)
// and the sentence with the words highlighted. Used by Study and Search.
import type { SearchHit, SearchMatch } from "../lib/types";
import { Icon } from "./icons";
import { Highlighted } from "./QuickSearch";

export function matchesOf(h: SearchHit): SearchMatch[] {
  if (h.matches?.length) return h.matches;
  return h.highlights.length ? [{ section: h.section ?? null, page: h.page ?? null, snippet: h.snippet, highlights: h.highlights }] : [];
}

export function Where({ m }: { m: Pick<SearchMatch, "section" | "page"> }) {
  if (!m.section && !m.page) return null;
  return (
    <span className="dm-where">
      {m.section && <><Icon name="list" />{m.section}</>}
      {m.page ? <span className="dm-page" title="Approximate page, from where Word last broke the pages when the file was saved">≈ page {m.page}</span> : null}
    </span>
  );
}

export function DocMatches({ hit, max = 8, onOpen }: { hit: SearchHit; max?: number; onOpen?: () => void }) {
  const ms = matchesOf(hit).slice(0, max);
  if (!ms.length) return null;
  return (
    <div className="dmatches">
      {ms.map((m, i) => (
        <button key={i} className="dmatch" onClick={(e) => { e.stopPropagation(); onOpen?.(); }} title="Open the document">
          <Where m={m} />
          <span className="dm-text"><Highlighted text={m.snippet} ranges={m.highlights} /></span>
        </button>
      ))}
    </div>
  );
}
