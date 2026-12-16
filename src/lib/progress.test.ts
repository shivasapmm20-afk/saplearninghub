import { bestStreak, daysTo, monthMinutes, readiness, streak, weakestTopics, weekMinutes, weightMidpoint } from "./progress";

const D = (s: string) => new Date(`${s}T12:00:00`);

describe("weight midpoints", () => {
  it("parses ranges, upper bounds and plain numbers", () => {
    expect(weightMidpoint("21-30")).toBe(25.5);
    expect(weightMidpoint("11-20%")).toBe(15.5);
    expect(weightMidpoint("<=10")).toBe(5);
    expect(weightMidpoint("≤10")).toBe(5);
    expect(weightMidpoint(12)).toBe(12);
    expect(weightMidpoint("")).toBe(0);
    expect(weightMidpoint(null)).toBe(0);
  });
});

describe("readiness", () => {
  it("weights area completion by weight midpoint", () => {
    const r = readiness([
      { weight: "21-30", done: 1, total: 1 },
      { weight: "<=10", done: 0, total: 4 },
    ]);
    expect(r).toBeCloseTo(25.5 / 30.5, 6);
  });
  it("is 0 with no areas or no weights", () => {
    expect(readiness([])).toBe(0);
    expect(readiness([{ weight: "", done: 1, total: 1 }])).toBe(0);
  });
  it("treats an area without objectives as 0% done", () => {
    expect(readiness([{ weight: "10", done: 0, total: 0 }, { weight: "10", done: 2, total: 2 }])).toBe(0.5);
  });
});

describe("journal streak", () => {
  const e = (date: string, minutes = 30) => ({ date, minutes });
  it("counts consecutive days ending today", () => {
    expect(streak([e("2026-12-14"), e("2026-12-15"), e("2026-12-16")], D("2026-12-16"))).toBe(3);
  });
  it("keeps yesterday's streak while today is not written yet", () => {
    expect(streak([e("2026-12-14"), e("2026-12-15")], D("2026-12-16"))).toBe(2);
  });
  it("ignores days with zero minutes and breaks on gaps", () => {
    expect(streak([e("2026-12-13"), e("2026-12-15", 0), e("2026-12-16")], D("2026-12-16"))).toBe(1);
    expect(streak([e("2026-12-10")], D("2026-12-16"))).toBe(0);
  });
  it("finds the best run", () => {
    expect(bestStreak([e("2026-12-01"), e("2026-12-02"), e("2026-12-03"), e("2026-12-05"), e("2026-12-06")])).toBe(3);
  });
});

describe("time maths", () => {
  it("buckets minutes into Monday..Sunday", () => {
    // 16 Dec 2026 is a Wednesday
    const w = weekMinutes([{ date: "2026-12-14", minutes: 60 }, { date: "2026-12-16", minutes: 30 }, { date: "2026-12-13", minutes: 99 }], D("2026-12-16"));
    expect(w).toEqual([60, 0, 30, 0, 0, 0, 0]);
  });
  it("sums the last six months", () => {
    const m = monthMinutes([{ date: "2026-12-01", minutes: 60 }, { date: "2026-07-31", minutes: 10 }, { date: "2026-06-30", minutes: 5 }], 6, D("2026-12-16"));
    expect(m.map((x) => x.minutes)).toEqual([10, 0, 0, 0, 0, 60]);
  });
  it("counts days to the exam", () => {
    expect(daysTo("2027-01-23", D("2026-12-13"))).toBe(41);
    expect(daysTo("", D("2026-12-13"))).toBeNull();
  });
  it("ranks weakest topics over the last 30 days", () => {
    const w = weakestTopics(
      [
        { topic: "MRP", score: 1, date: "2026-12-10" },
        { topic: "MRP", score: 2, date: "2026-12-11" },
        { topic: "OBYC", score: 4, date: "2026-12-12" },
        { topic: "Old", score: 1, date: "2026-10-01" },
      ],
      30,
      D("2026-12-16"),
    );
    expect(w.map((x) => x.topic)).toEqual(["MRP", "OBYC"]);
    expect(w[0].avg).toBe(1.5);
  });
});
