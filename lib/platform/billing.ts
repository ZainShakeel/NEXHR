/** Pure billing helpers for the platform console (safe to import from client components). */
import { addMonths } from "@/lib/dates";
import { round2 } from "@/lib/format";

export const BILLING_CYCLES = ["MONTHLY", "YEARLY"] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

/** End of the paid period that starts on `start` (date-only). */
export const periodEnd = (start: Date, cycle: string) => addMonths(start, cycle === "YEARLY" ? 12 : 1);

/** Monthly-equivalent value of a subscription (a yearly payment counts as 1/12 per month). */
export const monthlyEquivalent = (sub: { amount: number; cycle: string }) => (sub.cycle === "YEARLY" ? round2(sub.amount / 12) : sub.amount);

/** "1.4 MB" */
export function formatBytes(bytes: number | null | undefined): string {
  const b = bytes ?? 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
