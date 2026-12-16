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
