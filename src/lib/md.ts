// Markdown body helpers: "## Heading" sections and syllabus checkbox trees.
// Everything here edits text in place so the file round-trips byte for byte
// apart from the part the user changed.

export interface Section {
  heading: string; // "" for text before the first "## "
  text: string;
}

/**
 * Split a body into level-2 sections. Joining them back gives the same body.
 * A heading section's `text` starts with "\n" when it has any lines under it.
 */
export function splitSections(body: string): Section[] {
  const out: Section[] = [];
  let heading: string | null = null;
  let buf: string[] = [];
  const flush = () => {
    if (heading === null) {
      if (buf.length > 0 || body === "") out.push({ heading: "", text: buf.join("\n") });
    } else {
      out.push({ heading, text: buf.length ? `\n${buf.join("\n")}` : "" });
    }
    buf = [];
  };
  const lines = body === "" ? [] : body.split("\n");
  for (const line of lines) {
    const m = /^##\s+(.*)$/.exec(line);
    if (m) {
      flush();
      heading = m[1].trim();
    } else {
      buf.push(line);
    }
  }
  flush();
  return out;
}

export function joinSections(sections: Section[]): string {
  return sections.map((s) => (s.heading ? `## ${s.heading}${s.text}` : s.text)).join("\n");
}

/** Text of one section, trimmed, or "" if missing. */
export function sectionText(body: string, heading: string): string {
  const s = splitSections(body).find((x) => x.heading.toLowerCase() === heading.toLowerCase());
  return s ? s.text.trim() : "";
}

/** Replace the text of one section (adds the section at the end if missing). */
export function setSection(body: string, heading: string, text: string): string {
  const secs = splitSections(body);
  const s = secs.find((x) => x.heading.toLowerCase() === heading.toLowerCase());
  const t = `\n${text.trim()}\n`;
  if (s) s.text = t;
  else secs.push({ heading, text: t });
  return joinSections(secs);
}

/** Plain-text preview of a Markdown fragment (for cards and tiles). */
export function plain(md: string, max = 160): string {
  const s = md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/^\s*[-*]\s+(\[[ xX]\]\s*)?/gm, "")
    .replace(/[*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// ------------------------------------------------------------------ syllabus

export interface Objective {
  line: number; // index into body.split("\n")
  depth: number;
  done: boolean;
  text: string; // without tags and links
  confidence: number; // 0 = not rated
  links: string[]; // wiki-link targets
  children: Objective[];
}

const CHECK = /^(\s*)[-*]\s+\[( |x|X)\]\s?(.*)$/;

/** Parse Markdown checkboxes (nestable by indentation) into a tree. */
export function parseObjectives(body: string): Objective[] {
  const roots: Objective[] = [];
  const stack: { indent: number; node: Objective }[] = [];
  body.split("\n").forEach((raw, line) => {
    const m = CHECK.exec(raw);
    if (!m) return;
    const rest = m[3];
    const conf = /#confidence\/([1-5])/.exec(rest);
    const links = [...rest.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)].map((x) => x[1].trim());
    const text = rest
      .replace(/#confidence\/[1-5]/g, "")
      .replace(/\[\[[^\]]+\]\]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) return; // the template's empty "- [ ] " line
    const indent = m[1].replace(/\t/g, "    ").length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const node: Objective = { line, depth: stack.length, done: m[2] !== " ", text, confidence: conf ? Number(conf[1]) : 0, links, children: [] };
    if (stack.length) stack[stack.length - 1].node.children.push(node);
    else roots.push(node);
    stack.push({ indent, node });
  });
  return roots;
}

export function flatten(objs: Objective[]): Objective[] {
  return objs.flatMap((o) => [o, ...flatten(o.children)]);
}

/** Leaf objectives count toward progress; a parent with children is a heading. */
export function leaves(objs: Objective[]): Objective[] {
  return flatten(objs).filter((o) => o.children.length === 0);
}

export function toggleObjective(body: string, line: number, done: boolean): string {
  const lines = body.split("\n");
  lines[line] = lines[line].replace(/\[( |x|X)\]/, done ? "[x]" : "[ ]");
  return lines.join("\n");
}

export function setConfidence(body: string, line: number, stars: number): string {
  const lines = body.split("\n");
  const l = lines[line].replace(/\s*#confidence\/[1-5]/g, "");
  lines[line] = stars > 0 ? `${l.replace(/\s+$/, "")}  #confidence/${stars}` : l;
  return lines.join("\n");
}

/** Add an objective at the end of the list (replacing the template's empty checkbox). */
export function addObjective(body: string, text: string): string {
  const clean = text.replace(/\n/g, " ").trim();
  const lines = body.replace(/\s+$/, "").split("\n");
  const emptyIdx = lines.findIndex((l) => /^\s*[-*]\s+\[ \]\s*$/.test(l));
  if (emptyIdx >= 0) lines[emptyIdx] = `- [ ] ${clean}`;
  else lines.push(`- [ ] ${clean}`);
  return `${lines.join("\n")}\n`;
}

// ---- syllabus editing: every change works on the raw lines so anything else
// in the file (notes, headings, unknown tags) is left exactly as it was.

function indentAt(l: string): number {
  return (/^(\s*)/.exec(l)?.[1] ?? "").replace(/\t/g, "    ").length;
}

/** Index just past an objective's last child line. */
function subtreeEnd(lines: string[], line: number): number {
  const ind = indentAt(lines[line]);
  let j = line + 1;
  while (j < lines.length && lines[j].trim() !== "" && indentAt(lines[j]) > ind) j++;
  return j;
}

/** Change an objective's text; its tick, star rating and chapter links stay. */
export function editObjective(body: string, line: number, text: string): string {
  const lines = body.split("\n");
  const m = CHECK.exec(lines[line] ?? "");
  if (!m) return body;
  const clean = text.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return body;
  const rest = m[3];
  const conf = /#confidence\/[1-5]/.exec(rest)?.[0];
  const links = /\[\[/.test(clean) ? [] : [...rest.matchAll(/\[\[[^\]]+\]\]/g)].map((x) => x[0]);
  lines[line] = `${m[1]}- [${m[2]}] ${[clean, conf, ...links].filter(Boolean).join("  ")}`;
  return lines.join("\n");
}

/** Remove an objective together with its sub-objectives. */
export function deleteObjective(body: string, line: number): string {
  const lines = body.split("\n");
  if (!CHECK.test(lines[line] ?? "")) return body;
  lines.splice(line, subtreeEnd(lines, line) - line);
  return lines.join("\n");
}

/** Add a sub-objective as the last child of an objective. */
export function addChildObjective(body: string, line: number, text: string): string {
  const lines = body.split("\n");
  const m = CHECK.exec(lines[line] ?? "");
  const clean = text.replace(/\n/g, " ").trim();
  if (!m || !clean) return body;
  lines.splice(subtreeEnd(lines, line), 0, `${m[1]}    - [ ] ${clean}`);
  return lines.join("\n");
}

/** Move an objective (with its children) above or below its neighbour at the same level. */
export function moveObjective(body: string, line: number, dir: -1 | 1): string {
  const lines = body.split("\n");
  if (!CHECK.test(lines[line] ?? "")) return body;
  const ind = indentAt(lines[line]);
  const end = subtreeEnd(lines, line);
  if (dir === 1) {
    const n = lines[end];
    if (n === undefined || !CHECK.test(n) || indentAt(n) !== ind) return body;
    const nEnd = subtreeEnd(lines, end);
    const moved = [...lines.slice(end, nEnd), ...lines.slice(line, end)];
    lines.splice(line, nEnd - line, ...moved);
    return lines.join("\n");
  }
  let p = line - 1;
  while (p >= 0 && lines[p].trim() !== "" && indentAt(lines[p]) > ind) p--;
  if (p < 0 || !CHECK.test(lines[p]) || indentAt(lines[p]) !== ind) return body;
  const moved = [...lines.slice(line, end), ...lines.slice(p, line)];
  lines.splice(p, end - p, ...moved);
  return lines.join("\n");
}
