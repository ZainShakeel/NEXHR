/** Shared constants and pure helpers for the Performance module (safe to import from client components). */

export const COMPETENCIES = ["Quality of work", "Productivity", "Communication", "Teamwork", "Initiative", "Reliability"] as const;

export type CompetencyRating = { name: string; self: number | null; manager: number | null };

export const RATING_LABELS: Record<number, string> = {
  1: "Needs improvement",
  2: "Below expectations",
  3: "Meets expectations",
  4: "Exceeds expectations",
  5: "Outstanding",
};

export const GOAL_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;

/** Employees that take part in goals / review cycles. */
export const WORKING_STATUSES = ["ACTIVE", "PROBATION", "NOTICE_PERIOD"] as const;

const validRating = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
};

/** Reads the `competencies` JSON column into the fixed competency list (missing entries become nulls). */
export function parseCompetencies(json: unknown): CompetencyRating[] {
  const rows = Array.isArray(json) ? (json as Record<string, unknown>[]) : [];
  return COMPETENCIES.map((name) => {
    const row = rows.find((r) => r && typeof r === "object" && r.name === name);
    return { name, self: validRating(row?.self), manager: validRating(row?.manager) };
  });
}

/** 100 → COMPLETED, above 0 → IN_PROGRESS, otherwise NOT_STARTED. */
export const goalStatusFor = (progress: number) => (progress >= 100 ? "COMPLETED" : progress > 0 ? "IN_PROGRESS" : "NOT_STARTED");

/** Weighted average progress (0-100) over goals that are not cancelled. */
export function weightedProgress(goals: { progress: number; weight: number; status: string }[]): number {
  const live = goals.filter((g) => g.status !== "CANCELLED");
  const total = live.reduce((a, g) => a + Math.max(1, g.weight), 0);
  if (!total) return 0;
  return Math.round(live.reduce((a, g) => a + g.progress * Math.max(1, g.weight), 0) / total);
}

export const ratingText = (n: number | null | undefined) => (n == null ? "Not rated" : `${Number.isInteger(n) ? n : n.toFixed(1)} / 5 · ${RATING_LABELS[Math.round(n)] ?? ""}`);
