/** Read helpers shared by the payroll pages. Always pass the session's companyId. */
import { db } from "../db";
import { fiscalYearOf } from "../dates";
import { round2 } from "../format";
import { fiscalMonthsUpTo } from "./calc";

/** Fiscal-year-to-date totals of one employee up to and including the given payroll month. */
export async function employeeYtd(companyId: string, employeeId: string, year: number, month: number, startMonth: number, opts?: { includeRunId?: string }) {
  const months = fiscalMonthsUpTo(year, month, startMonth);
  const slips = await db.payslip.findMany({
    where: { companyId, employeeId, OR: months },
    select: { totalEarnings: true, totalDeductions: true, incomeTax: true, netPay: true, runId: true, run: { select: { status: true } } },
  });
  const visible = slips.filter((p) => p.run.status !== "DRAFT" || p.runId === opts?.includeRunId);
  const sum = (f: (p: (typeof visible)[number]) => number) => round2(visible.reduce((a, p) => a + f(p), 0));
  return {
    fiscalYear: fiscalYearOf(year, month, startMonth), months: visible.length,
    gross: sum((p) => p.totalEarnings), deductions: sum((p) => p.totalDeductions), tax: sum((p) => p.incomeTax), net: sum((p) => p.netPay),
  };
}

/** Company settings row (created on demand for old workspaces). */
export async function payrollSettings(companyId: string) {
  return (await db.companySettings.findUnique({ where: { companyId } })) ?? (await db.companySettings.create({ data: { companyId } }));
}
