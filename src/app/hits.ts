// Turning a file path / search hit into a tab view.
import type { View } from "../store/hub";
import { baseName, parentDir } from "../lib/fm";
import type { IconName } from "./icons";

export const KIND_LABEL: Record<string, [string, string, IconName]> = {
  chapter: ["Chapters (Word)", "Chapter", "note"],
  doc: ["Docs", "Doc", "note"],
  note: ["SAP Notes", "SAP Note", "note"],
  question: ["Interview questions", "Question", "quiz"],
  journal: ["Journal", "Journal", "pen"],
  task: ["Tasks", "Task", "check"],
  link: ["Links", "Link", "link"],
  book: ["Books", "Book", "library"],
  syllabus: ["Syllabus", "Syllabus", "tree"],
  goal: ["Goals", "Goal", "target"],
  exam: ["Exams", "Exam", "flag"],
};

export function kindMeta(kind: string): [string, string, IconName] {
  return KIND_LABEL[kind] ?? [kind, kind, "note"];
}

const TYPE_OF_KIND: Record<string, string> = { note: "sap-note" };

export function viewForPath(path: string, kind: string, title: string): View {
  const low = path.toLowerCase();
  if ((low.endsWith(".docx") || low.endsWith(".docx.cloud.md")) && path.startsWith("03-study/")) {
    const parts = path.split("/");
    return { kind: "chapter", path, title: baseName(path.replace(/\.cloud\.md$/i, "")), topic: parts[1] ?? "", dir: parentDir(path) };
  }
  if (path.startsWith("03-study/") && path.endsWith("_topic.md")) {
    const dir = parentDir(path);
    return { kind: "topic", dir, name: dir.split("/").pop() ?? title };
  }
  return { kind: "record", path, title: title.length > 40 ? `${title.slice(0, 38)}…` : title, type: TYPE_OF_KIND[kind] ?? kind };
}
