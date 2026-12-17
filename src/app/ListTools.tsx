// Shared sort + date-range filter for list screens (Links, SAP Notes).
import { addDays, ymd } from "../lib/dates";

export type DatePreset = "all" | "7" | "30" | "90" | "year" | "custom";
export interface DateFilter {
  preset: DatePreset;
  from: string;
  to: string;
}
export const NO_DATE_FILTER: DateFilter = { preset: "all", from: "", to: "" };

/** Inclusive YYYY-MM-DD bounds for a filter, or nulls for no limit. */
export function dateBounds(f: DateFilter, today = new Date()): [string | null, string | null] {
  switch (f.preset) {
    case "all": return [null, null];
    case "7": case "30": case "90": return [ymd(addDays(today, -Number(f.preset) + 1)), null];
    case "year": return [`${today.getFullYear()}-01-01`, null];
    case "custom": return [f.from || null, f.to || null];
  }
}

export function inRange(date: string, b: [string | null, string | null]): boolean {
  const d = date.slice(0, 10);
  if (!b[0] && !b[1]) return true;
  if (!d) return false;
  return (!b[0] || d >= b[0]) && (!b[1] || d <= b[1]);
}

export function DateFilterBar({ value, onChange, label = "Added" }: { value: DateFilter; onChange: (f: DateFilter) => void; label?: string }) {
  return (
    <div className="row datefilter" style={{ gap: 6 }}>
      <span className="tiny muted">{label}</span>
      <select className="field slim" aria-label={`${label} date range`} value={value.preset} onChange={(e) => onChange({ ...value, preset: e.target.value as DatePreset })}>
        <option value="all">Any time</option>
        <option value="7">Last 7 days</option>
        <option value="30">Last 30 days</option>
        <option value="90">Last 3 months</option>
        <option value="year">This year</option>
        <option value="custom">Between…</option>
      </select>
      {value.preset === "custom" && (
        <>
          <input type="date" className="field slim" aria-label="From date" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          <span className="tiny muted">to</span>
          <input type="date" className="field slim" aria-label="To date" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} />
        </>
      )}
    </div>
  );
}

export function SortSelect<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="row" style={{ gap: 6 }}>
      <span className="tiny muted">Sort</span>
      <select className="field slim" aria-label="Sort by" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}
