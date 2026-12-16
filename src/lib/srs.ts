// Spaced repetition for interview questions (spec 9.8, SM-2 style, self-graded).
import { addDays, ymd } from "./dates";

export type Grade = "again" | "hard" | "good" | "easy";
export const GRADES: Grade[] = ["again", "hard", "good", "easy"];
export const GRADE_SCORE: Record<Grade, number> = { again: 1, hard: 2, good: 3, easy: 4 };

export interface Schedule {
  interval_days: number;
  ease: number;
  next_review: string;
}

const MIN_EASE = 1.3;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Again: 1 day, ease -0.2 · Hard: interval x 1.2, ease -0.15 ·
 * Good: interval x ease · Easy: interval x ease x 1.3, ease +0.15. Ease never below 1.3.
 * A new card (interval 0) counts as interval 1 for the multipliers.
 */
export function review(prev: { interval_days: number; ease: number }, grade: Grade, today = new Date()): Schedule {
  const base = Math.max(1, prev.interval_days || 0);
  let ease = prev.ease > 0 ? prev.ease : 2.5;
  let interval: number;
  switch (grade) {
    case "again":
      interval = 1;
      ease -= 0.2;
      break;
    case "hard":
      interval = base * 1.2;
      ease -= 0.15;
      break;
    case "good":
      interval = base * ease;
      break;
    case "easy":
      interval = base * ease * 1.3;
      ease += 0.15;
      break;
  }
  ease = Math.max(MIN_EASE, round2(ease));
  const days = Math.max(1, Math.round(interval));
  return { interval_days: days, ease, next_review: ymd(addDays(today, days)) };
}

/** Preview "next in N days" for each grade button. */
export function preview(prev: { interval_days: number; ease: number }): Record<Grade, number> {
  const out = {} as Record<Grade, number>;
  for (const g of GRADES) out[g] = review(prev, g).interval_days;
  return out;
}

export function isDue(nextReview: string, today = new Date()): boolean {
  return !nextReview || nextReview.slice(0, 10) <= ymd(today);
}

/** Fisher-Yates with an injectable random source (tests). */
export function shuffle<T>(xs: T[], rnd = Math.random): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
