import { isDue, preview, review, shuffle } from "./srs";

const today = new Date("2026-12-16T09:00:00");

describe("spaced repetition", () => {
  it("Again resets to 1 day and lowers ease by 0.2", () => {
    expect(review({ interval_days: 10, ease: 2.5 }, "again", today)).toEqual({ interval_days: 1, ease: 2.3, next_review: "2026-12-17" });
  });
  it("Hard multiplies the interval by 1.2 and lowers ease by 0.15", () => {
    const r = review({ interval_days: 10, ease: 2.5 }, "hard", today);
    expect(r.interval_days).toBe(12);
    expect(r.ease).toBe(2.35);
  });
  it("Good multiplies by ease", () => {
    const r = review({ interval_days: 4, ease: 2.5 }, "good", today);
    expect(r).toEqual({ interval_days: 10, ease: 2.5, next_review: "2026-12-26" });
  });
  it("Easy multiplies by ease x 1.3 and raises ease by 0.15", () => {
    const r = review({ interval_days: 4, ease: 2.5 }, "easy", today);
    expect(r.interval_days).toBe(13);
    expect(r.ease).toBe(2.65);
  });
  it("never lets ease drop below 1.3", () => {
    expect(review({ interval_days: 3, ease: 1.35 }, "again", today).ease).toBe(1.3);
  });
  it("treats a new card as interval 1", () => {
    expect(preview({ interval_days: 0, ease: 2.5 })).toEqual({ again: 1, hard: 1, good: 3, easy: 3 });
  });
  it("is due on or before today", () => {
    expect(isDue("2026-12-16", today)).toBe(true);
    expect(isDue("2026-12-15", today)).toBe(true);
    expect(isDue("2026-12-17", today)).toBe(false);
    expect(isDue("", today)).toBe(true);
  });
  it("shuffles without losing items", () => {
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const s = shuffle([1, 2, 3, 4, 5], rnd);
    expect([...s].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});
