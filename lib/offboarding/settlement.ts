/**
 * Final settlement calculator for a separation.
 *
 * Lines
 *  + Unpaid salary for the days worked in the final month up to the last working day
 *      (daily rate = current monthly gross ÷ days in that month) — skipped when a payslip already exists for that month.
 *  + Leave encashment: available balance of every `encashable` leave type × basic ÷ 30.
 *  − Notice shortfall recovery (resignations only): days short of the notice period × daily gross.
 *  − Outstanding loan / advance balances.
 *  + Approved expense claims that have not been reimbursed yet.
 *  ± Custom lines added by an admin.
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, daysInMonth, diffDays, fmtDate, monthName, monthRange } from "@/lib/dates";
import { money, round2 } from "@/lib/format";
import { availableOf, leaveYearOf } from "@/lib/leave-balances";

export interface SettlementLine {
  /** Stable id of the line (custom lines get a random one so they can be removed). */
  key: string;
  label: string;
  detail?: string;
  kind: "EARNING" | "DEDUCTION";
  amount: number;
  custom?: boolean;
}
export interface SettlementData {
  lines: SettlementLine[];
  /** Admin-entered lines; kept separately so a recalculation never loses them. */
  custom: SettlementLine[];
  additions: number;
  deductions: number;
  net: number;
  basic: number;
  gross: number;
  dailyRate: number;
  noticePeriodDays: number;
  notes: string[];
  computedAt: string;
}

/** Reads the custom lines stored in Separation.settlement (tolerates null / legacy shapes). */
export function customLinesOf(json: unknown): SettlementLine[] {
  const raw = (json as { custom?: unknown } | null)?.custom;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((l) => {
    const x = l as Partial<SettlementLine>;
    if (!x || typeof x.label !== "string" || typeof x.amount !== "number" || !isFinite(x.amount)) return [];
    return [{ key: String(x.key ?? Math.random().toString(36).slice(2)), label: x.label, detail: typeof x.detail === "string" ? x.detail : undefined, kind: x.kind === "DEDUCTION" ? "DEDUCTION" as const : "EARNING" as const, amount: round2(Math.abs(x.amount)), custom: true }];
  });
}
/** A finalized snapshot stored in Separation.settlement, or null when it only holds draft custom lines. */
export function savedSettlementOf(json: unknown): SettlementData | null {
  const x = json as Partial<SettlementData> | null;
  if (!x || !Array.isArray(x.lines) || typeof x.net !== "number") return null;
  return { ...(x as SettlementData), custom: customLinesOf(json), notes: Array.isArray(x.notes) ? x.notes : [] };
}
export const toJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;

export function totalsOf(lines: SettlementLine[]) {
  const additions = round2(lines.filter((l) => l.kind === "EARNING").reduce((a, l) => a + l.amount, 0));
  const deductions = round2(lines.filter((l) => l.kind === "DEDUCTION").reduce((a, l) => a + l.amount, 0));
  return { additions, deductions, net: round2(additions - deductions) };
}

export async function computeSettlement(
  companyId: string,
  sep: { employeeId: string; type: string; noticeDate: Date; lastWorkingDay: Date },
  custom: SettlementLine[] = [],
): Promise<SettlementData> {
  const lwd = sep.lastWorkingDay;
  const year = lwd.getUTCFullYear();
  const month = lwd.getUTCMonth() + 1;
  const [company, settings, emp, structures, payslip, loans, claims] = await Promise.all([
    db.company.findUnique({ where: { id: companyId }, select: { currency: true } }),
    db.companySettings.findUnique({ where: { companyId }, select: { noticePeriodDays: true, leaveYearStartMonth: true } }),
    db.employee.findFirst({ where: { id: sep.employeeId, companyId }, select: { joinDate: true } }),
    db.salaryStructure.findMany({ where: { employeeId: sep.employeeId, employee: { companyId } }, orderBy: [{ isCurrent: "desc" }, { effectiveFrom: "desc" }], take: 1 }),
    db.payslip.findFirst({ where: { companyId, employeeId: sep.employeeId, month, year }, select: { id: true } }),
    db.loan.findMany({ where: { companyId, employeeId: sep.employeeId, status: "ACTIVE", balance: { gt: 0 } }, orderBy: { createdAt: "asc" } }),
    db.expenseClaim.findMany({ where: { companyId, employeeId: sep.employeeId, status: "APPROVED", payslipId: null }, orderBy: { expenseDate: "asc" } }),
  ]);
  const cur = company?.currency ?? "PKR";
  const structure = structures[0] ?? null;
  const basic = structure?.basic ?? 0;
  const gross = structure?.gross ?? 0;
  const dim = daysInMonth(year, month);
  const dailyRate = gross / dim;
  const noticePeriodDays = settings?.noticePeriodDays ?? 30;
  const lines: SettlementLine[] = [];
  const notes: string[] = [];
  if (!structure) notes.push("No salary structure is set for this employee, so salary, encashment and notice lines are calculated as zero.");

  // 1. Salary for the days worked in the final month
  const label = `${monthName(month)} ${year}`;
  if (payslip) notes.push(`Salary for ${label} is not included because a payslip already exists for that month.`);
  else if (gross > 0) {
    const { start } = monthRange(year, month);
    const from = emp && emp.joinDate > start ? emp.joinDate : start;
    const days = diffDays(lwd, from) + 1;
    if (days > 0) {
      lines.push({ key: "salary", kind: "EARNING", label: `Salary for ${label}`, amount: round2(days * dailyRate), detail: `${days} of ${dim} days (${fmtDate(from)} – ${fmtDate(lwd)}) × ${money(round2(dailyRate), cur)} per day` });
    }
  }

  // 2. Leave encashment
  const balances = await db.leaveBalance.findMany({
    where: { employeeId: sep.employeeId, year: leaveYearOf(lwd, settings?.leaveYearStartMonth ?? 1), leaveType: { companyId, encashable: true } },
    include: { leaveType: { select: { name: true } } },
  });
  for (const b of balances) {
    const available = availableOf(b);
    if (available > 0 && basic > 0) {
      lines.push({ key: `leave-${b.leaveTypeId}`, kind: "EARNING", label: `Leave encashment — ${b.leaveType.name}`, amount: round2((available * basic) / 30), detail: `${available} day${available === 1 ? "" : "s"} × basic ${money(basic, cur)} ÷ 30` });
    }
  }

  // 3. Approved expense claims not yet reimbursed
  for (const c of claims) {
    lines.push({ key: `expense-${c.id}`, kind: "EARNING", label: `Expense claim — ${c.title}`, amount: round2(c.amount), detail: `Approved claim dated ${fmtDate(c.expenseDate)}` });
  }

  // 4. Notice shortfall (only when the employee resigns; a shortfall on a company-initiated exit is not recovered from the employee)
  const requiredLastDay = addDays(sep.noticeDate, noticePeriodDays);
  if (sep.type === "RESIGNATION" && lwd < requiredLastDay) {
    const short = diffDays(requiredLastDay, lwd);
    if (gross > 0) {
      lines.push({ key: "notice", kind: "DEDUCTION", label: "Notice period shortfall", amount: round2(short * dailyRate), detail: `${short} day${short === 1 ? "" : "s"} short of the ${noticePeriodDays}-day notice period × ${money(round2(dailyRate), cur)} per day` });
    }
  } else if (sep.type !== "RESIGNATION" && lwd < requiredLastDay) {
    notes.push("The notice period was not fully served, but no recovery applies because the separation was not a resignation. Add a custom line if pay in lieu of notice is due.");
  }

  // 5. Outstanding loans / advances
  for (const l of loans) {
    lines.push({ key: `loan-${l.id}`, kind: "DEDUCTION", label: `Outstanding ${l.type === "ADVANCE" ? "salary advance" : "loan"}`, amount: round2(l.balance), detail: `Remaining balance of ${money(l.amount, cur)} ${l.type === "ADVANCE" ? "advance" : "loan"}` });
  }

  const all = [...lines, ...custom.map((c) => ({ ...c, custom: true }))];
  return { lines: all, custom, ...totalsOf(all), basic, gross, dailyRate: round2(dailyRate), noticePeriodDays, notes, computedAt: new Date().toISOString() };
}
