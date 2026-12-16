// Body editor for Markdown records: each "## Section" is a heading with an
// auto-growing text area. Autosaves within a second; never loses text.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { joinSections, splitSections, type Section } from "../../lib/md";

function Grow({ value, onChange, placeholder, label, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; label: string; autoFocus?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return <textarea ref={ref} className="grow-ta" value={value} placeholder={placeholder} aria-label={label} onChange={(e) => onChange(e.target.value)} rows={1} autoFocus={autoFocus} spellCheck />;
}

/** Text inside a section without the blank lines the template puts around it. */
function inner(text: string): string {
  return text.replace(/^\n+/, "").replace(/\n+$/, "");
}

export function SectionEditor({ body, onChange, placeholders = {}, focusFirst }: { body: string; onChange: (body: string) => void; placeholders?: Record<string, string>; focusFirst?: boolean }) {
  const [secs, setSecs] = useState<Section[]>(() => splitSections(body));
  const last = useRef(body);
  useEffect(() => {
    if (body !== last.current) {
      last.current = body;
      setSecs(splitSections(body));
    }
  }, [body]);

  const update = (i: number, text: string) => {
    const next = secs.map((s, j) => (j === i ? { ...s, text: s.heading ? `\n${text}\n` : text } : s));
    setSecs(next);
    const b = joinSections(next);
    last.current = b;
    onChange(b);
  };

  const hasHeadings = secs.some((s) => s.heading);
  return (
    <div className="editor sections">
      {secs.map((s, i) =>
        s.heading ? (
          <div key={i} className="sec">
            <h2>{s.heading}</h2>
            <Grow value={inner(s.text)} onChange={(v) => update(i, v)} placeholder={placeholders[s.heading] ?? "Write here…"} label={s.heading} autoFocus={focusFirst && i === 0} />
          </div>
        ) : (
          (s.text.trim() || !hasHeadings) && (
            <Grow key={i} value={s.text} onChange={(v) => update(i, v)} placeholder="Write here…" label="Text" autoFocus={focusFirst && i === 0} />
          )
        ),
      )}
    </div>
  );
}
