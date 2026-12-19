import { addObjective, joinSections, leaves, parseObjectives, plain, sectionText, setConfidence, setSection, splitSections, toggleObjective } from "./md";
import { addChildObjective, deleteObjective, editObjective, moveObjective } from "./md";

const NOTE = "## Purpose\nExplains PP.\n\n## Problem it solves\n\n## My notes\nClient A.\n";

describe("sections", () => {
  it("round-trips a body exactly", () => {
    for (const b of [NOTE, "", "intro\n## A\nx", "## A\n## B\n", "no headings at all\n"]) {
      expect(joinSections(splitSections(b))).toBe(b);
    }
  });
  it("reads and writes one section without touching the others", () => {
    expect(sectionText(NOTE, "purpose")).toBe("Explains PP.");
    const b = setSection(NOTE, "Problem it solves", "Invoice blocked with R.");
    expect(sectionText(b, "Problem it solves")).toBe("Invoice blocked with R.");
    expect(sectionText(b, "My notes")).toBe("Client A.");
    expect(sectionText(setSection(NOTE, "Solution / steps", "MRBR"), "Solution / steps")).toBe("MRBR");
  });
  it("makes a plain preview", () => {
    expect(plain("## H\n- [x] Tick [[source-list|Source List]] **bold**")).toBe("H Tick source-list bold");
  });
});

const SYL = `- [x] Create and process PRs and POs (ME51N, ME21N)  #confidence/5  [[purchasing]]
- [ ] Goods receipt (MIGO)  #confidence/4
- [ ] Logistics invoice verification (MIRO)  #confidence/3
    - [ ] Tolerance keys and blocking reasons
    - [x] GR/IR clearing (MR11)
- [ ] `;

describe("syllabus objectives", () => {
  it("parses nesting, confidence and links, skipping empty boxes", () => {
    const t = parseObjectives(SYL);
    expect(t).toHaveLength(3);
    expect(t[0]).toMatchObject({ done: true, confidence: 5, links: ["purchasing"], text: "Create and process PRs and POs (ME51N, ME21N)" });
    expect(t[2].children.map((c) => c.text)).toEqual(["Tolerance keys and blocking reasons", "GR/IR clearing (MR11)"]);
    expect(leaves(t).filter((o) => o.done)).toHaveLength(2);
  });
  it("ticks and rates one line only", () => {
    const t = parseObjectives(SYL);
    const ticked = toggleObjective(SYL, t[1].line, true);
    expect(ticked.split("\n")[1]).toBe("- [x] Goods receipt (MIGO)  #confidence/4");
    expect(ticked.split("\n").filter((_l, i) => i !== 1)).toEqual(SYL.split("\n").filter((_l, i) => i !== 1));
    expect(setConfidence(SYL, t[1].line, 2).split("\n")[1]).toBe("- [ ] Goods receipt (MIGO)  #confidence/2");
    expect(setConfidence(SYL, t[1].line, 0).split("\n")[1]).toBe("- [ ] Goods receipt (MIGO)");
  });
  it("adds an objective in place of the template's empty box", () => {
    expect(addObjective("- [ ] \n", "Maintain source list (ME01)")).toBe("- [ ] Maintain source list (ME01)\n");
    expect(addObjective("- [x] A\n", "B")).toBe("- [x] A\n- [ ] B\n");
  });
});

describe("syllabus editing", () => {
  const body = "- [x] A  #confidence/4  [[Chap A]]\n    - [ ] A1\n    - [ ] A2\n- [ ] B\n- [ ] C\n";
  it("edits text and keeps tick, stars and links", () => {
    expect(editObjective(body, 0, "A renamed").split("\n")[0]).toBe("- [x] A renamed  #confidence/4  [[Chap A]]");
  });
  it("deletes an objective with its children", () => {
    expect(deleteObjective(body, 0)).toBe("- [ ] B\n- [ ] C\n");
  });
  it("adds a sub-objective at the end of the children", () => {
    expect(addChildObjective(body, 0, "A3").split("\n")[3]).toBe("    - [ ] A3");
    expect(addChildObjective(body, 3, "B1").split("\n")[4]).toBe("    - [ ] B1");
  });
  it("moves whole subtrees among siblings", () => {
    expect(moveObjective(body, 0, 1)).toBe("- [ ] B\n- [x] A  #confidence/4  [[Chap A]]\n    - [ ] A1\n    - [ ] A2\n- [ ] C\n");
    expect(moveObjective(body, 3, -1)).toBe("- [ ] B\n- [x] A  #confidence/4  [[Chap A]]\n    - [ ] A1\n    - [ ] A2\n- [ ] C\n");
    expect(moveObjective(body, 2, -1)).toBe("- [x] A  #confidence/4  [[Chap A]]\n    - [ ] A2\n    - [ ] A1\n- [ ] B\n- [ ] C\n");
    expect(moveObjective(body, 0, -1)).toBe(body);
    expect(moveObjective(body, 4, 1)).toBe(body);
  });
});
