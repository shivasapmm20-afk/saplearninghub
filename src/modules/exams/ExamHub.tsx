// One Exam app (user request 0.1.7): each exam owns its syllabus, so the
// syllabus tree and the exam overview (date, readiness, goals, attempts) are
// two views of the same exam. The exam picked in either view is the target exam.
import { useState } from "react";
import { Seg } from "../../app/ui";
import { Syllabus } from "../syllabus/Syllabus";
import { Exams } from "./Exams";

type Part = "syllabus" | "overview";
const KEY = "hub.examhub.part";

export function ExamHub({ start }: { start?: Part }) {
  const [part, setPart] = useState<Part>(() => start ?? ((localStorage.getItem(KEY) as Part | null) === "overview" ? "overview" : "syllabus"));
  const pick = (p: Part) => {
    setPart(p);
    localStorage.setItem(KEY, p);
  };
  return (
    <>
      <div className="examhub-switch">
        <Seg value={part} onChange={pick} label="Exam view" options={[["syllabus", "Syllabus tree"], ["overview", "Exam date, readiness & goals"]]} />
      </div>
      {part === "syllabus" ? <Syllabus /> : <Exams />}
    </>
  );
}
