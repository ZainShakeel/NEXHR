import type { ExpenseStatus, Prisma } from "@prisma/client";
import { monthRange } from "@/lib/dates";
import { employeeSearch, parseYm } from "@/lib/loans";

export const EXPENSE_STATUSES: ExpenseStatus[] = ["PENDING", "APPROVED", "REIMBURSED", "REJECTED", "CANCELLED"];
/** Receipts: images and PDFs only. */
export const RECEIPT_TYPES = /^(image\/(png|jpe?g|gif|webp|heic|heif)|application\/pdf)$/i;

/** Filter for the admin "All claims" list and its CSV export. `withStatus: false` gives the base for the per-status totals. */
export function claimFilter(companyId: string, sp: Record<string, string | undefined>, withStatus = true): Prisma.ExpenseClaimWhereInput {
  const status = EXPENSE_STATUSES.find((x) => x === sp.status);
  const month = parseYm(sp.month);
  const range = month ? monthRange(month.year, month.month) : null;
  return {
    companyId,
    status: withStatus ? status : undefined,
    categoryId: sp.category || undefined,
    expenseDate: range ? { gte: range.start, lte: range.end } : undefined,
    employee: employeeSearch(sp.q),
  };
}

export type PayoutState = { label: string; tone: "blue" | "green" | "gray" | "amber"; payslipId: string | null };
/** How an approved claim is (or will be) paid out. null while there is nothing to say (pending / rejected / cancelled). */
export function payoutState(c: { status: string; viaPayroll: boolean; payslipId: string | null }): PayoutState | null {
  if (c.status === "REIMBURSED") return c.payslipId ? { label: "Paid with salary", tone: "green", payslipId: c.payslipId } : { label: "Paid manually", tone: "gray", payslipId: null };
  if (c.status === "APPROVED") {
    if (c.payslipId) return { label: "In payroll run", tone: "blue", payslipId: c.payslipId };
    return c.viaPayroll ? { label: "Queued for payroll", tone: "blue", payslipId: null } : { label: "Awaiting manual payment", tone: "amber", payslipId: null };
  }
  return null;
}
