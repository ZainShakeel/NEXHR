/**
 * Payroll engine. No session / permission imports: it is called from server actions (which authorise first),
 * the automation jobs and the seed script. Callers must make sure the run id belongs to their company.
 */
import { randomUUID } from "node:crypto";
import type { PayrollRun, Prisma } from "@prisma/client";
import { db } from "../db";
import { UserError } from "../action";
import { getDayMatrix, summarize } from "../calendar";
import { daysInMonth, dow, fiscalYearOf, monthName, monthRange, today } from "../dates";
import { fullName, round2 } from "../format";
import { LINE, computePayslip, fiscalMonthIndex, fiscalMonthsUpTo, taxableOfLines, type PayslipResult, type TaxSlabLike } from "./calc";

export { calcAnnualTax, computePayslip } from "./calc";
export type { PayslipInput, PayslipResult, PayLine, TaxSlabLike, PayPolicy } from "./calc";

const listNames = (names: string[], max = 25) => names.slice(0, max).join(", ") + (names.length > max ? ` and ${names.length - max} more` : "");

/**
 * Creates the payroll run for a month, or fully regenerates it while it is still a DRAFT.
 * Throws a UserError when the run is already APPROVED / PAID.
 */
export async function generatePayroll(companyId: string, year: number, month: number, actorName?: string): Promise<PayrollRun> {
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000 || year > 2100) throw new UserError("Please choose a valid payroll month.");
  const company = await db.company.findUnique({ where: { id: companyId }, include: { settings: true } });
  if (!company) throw new UserError("Company not found.");
  const settings = company.settings ?? (await db.companySettings.create({ data: { companyId } }));
  const { start, end } = monthRange(year, month);
  const label = `${monthName(month)} ${year}`;
  if (start > today(company.timezone)) throw new UserError(`Payroll for ${label} cannot be run yet because the month has not started.`);

  const existing = await db.payrollRun.findUnique({ where: { companyId_month_year: { companyId, month, year } } });
  if (existing && existing.status !== "DRAFT") {
    throw new UserError(`Payroll for ${label} is already ${existing.status === "PAID" ? "paid" : "approved"} and cannot be regenerated.${existing.status === "APPROVED" ? " Reopen it as a draft first." : ""}`);
  }

  // ── Who is on this payroll ──
  const employees = await db.employee.findMany({
    where: { companyId, joinDate: { lte: end }, OR: [{ exitDate: null }, { exitDate: { gte: start } }] },
    include: { designation: { select: { title: true } }, department: { select: { name: true } } },
    orderBy: { code: "asc" },
  });
  const structures = await db.salaryStructure.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, effectiveFrom: { lte: end } },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
    include: { lines: { include: { component: true } } },
  });
  const structureOf = new Map<string, (typeof structures)[number]>();
  for (const st of structures) if (!structureOf.has(st.employeeId)) structureOf.set(st.employeeId, st);
  const payable = employees.filter((e) => structureOf.has(e.id));
  const skipped = employees.filter((e) => !structureOf.has(e.id));
  if (payable.length === 0) {
    throw new UserError(`No employee has a salary structure effective in ${label}. Set salaries in Payroll → Salaries first.`);
  }
  const ids = payable.map((e) => e.id);

  // ── Batched inputs ──
  const startMonth = settings.fiscalYearStartMonth >= 1 && settings.fiscalYearStartMonth <= 12 ? settings.fiscalYearStartMonth : 7;
  const fyLabel = fiscalYearOf(year, month, startMonth);
  const fyIndex = fiscalMonthIndex(month, startMonth);
  const priorMonths = fiscalMonthsUpTo(year, month, startMonth).slice(0, -1);
  const [matrix, adjustments, claims, loans, pendingLoanLines, slabRows, components, priorSlips] = await Promise.all([
    getDayMatrix(companyId, { from: start, to: end, employeeIds: ids }),
    db.payrollAdjustment.findMany({ where: { companyId, year, month, employeeId: { in: ids } }, orderBy: { createdAt: "asc" } }),
    db.expenseClaim.findMany({
      where: {
        companyId, status: "APPROVED", viaPayroll: true, employeeId: { in: ids },
        OR: [{ payslipId: null }, ...(existing ? [{ payslip: { runId: existing.id } }] : [])],
      },
      orderBy: { createdAt: "asc" },
    }),
    db.loan.findMany({
      where: { companyId, status: "ACTIVE", balance: { gt: 0 }, employeeId: { in: ids }, OR: [{ startYear: { lt: year } }, { startYear: year, startMonth: { lte: month } }] },
      orderBy: { createdAt: "asc" },
    }),
    // Instalments already sitting in other unpaid payslips have not reduced the balance yet.
    db.payslipLine.findMany({
      where: { code: { startsWith: LINE.LOAN_PREFIX }, payslip: { companyId, isPaid: false, ...(existing ? { runId: { not: existing.id } } : {}) } },
      select: { code: true, amount: true },
    }),
    settings.taxEnabled ? db.taxSlab.findMany({ where: { companyId } }) : Promise.resolve([]),
    db.salaryComponent.findMany({ where: { companyId }, select: { code: true, type: true, taxable: true } }),
    settings.taxEnabled && priorMonths.length
      ? db.payslip.findMany({
          where: { companyId, employeeId: { in: ids }, OR: priorMonths },
          select: { employeeId: true, incomeTax: true, lines: { select: { type: true, code: true, amount: true } } },
        })
      : Promise.resolve([]),
  ]);

  const warnings: string[] = [];
  if (skipped.length) warnings.push(`No salary structure, not included (${skipped.length}): ${listNames(skipped.map((e) => `${fullName(e)} (${e.code})`))}.`);

  // Tax slabs for the fiscal year, falling back to the most recent year that has slabs.
  let slabs: TaxSlabLike[] = [];
  if (settings.taxEnabled) {
    const years = [...new Set(slabRows.map((r) => r.fiscalYear))].sort();
    const use = years.includes(fyLabel) ? fyLabel : years[years.length - 1];
    if (!use) warnings.push("Income tax is enabled but no tax slabs are configured, so no tax was deducted. Add slabs in Settings → Payroll & tax.");
    else {
      slabs = slabRows.filter((r) => r.fiscalYear === use);
      if (use !== fyLabel) warnings.push(`No tax slabs found for fiscal year ${fyLabel}; the ${use} slabs were used. Review them in Settings → Payroll & tax.`);
    }
  }
  const taxableCodes = new Set(components.filter((c) => c.type === "EARNING" && c.taxable).map((c) => c.code));
  const prior = new Map<string, { taxable: number; tax: number }>();
  for (const ps of priorSlips) {
    const cur = prior.get(ps.employeeId) ?? { taxable: 0, tax: 0 };
    cur.taxable += taxableOfLines(ps.lines, taxableCodes);
    cur.tax += ps.incomeTax;
    prior.set(ps.employeeId, cur);
  }
  const pendingLoan = new Map<string, number>();
  for (const l of pendingLoanLines) {
    const id = l.code.slice(LINE.LOAN_PREFIX.length);
    pendingLoan.set(id, (pendingLoan.get(id) ?? 0) + l.amount);
  }
  const group = <T extends { employeeId: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) { const list = m.get(r.employeeId); if (list) list.push(r); else m.set(r.employeeId, [r]); }
    return m;
  };
  const adjOf = group(adjustments), claimOf = group(claims), loanOf = group(loans);
  const weekend = new Set(settings.weekendDays);
  const dim = daysInMonth(year, month);

  // ── Compute every payslip ──
  const runId = existing?.id ?? randomUUID();
  const slipRows: Prisma.PayslipCreateManyInput[] = [];
  const lineRows: Prisma.PayslipLineCreateManyInput[] = [];
  const adjLinks: { payslipId: string; ids: string[] }[] = [];
  const claimLinks: { payslipId: string; ids: string[] }[] = [];
  const cappedNames: string[] = [];
  let totalGross = 0, totalDeductions = 0, totalNet = 0, employerExtra = 0;

  for (const e of payable) {
    const st = structureOf.get(e.id)!;
    const days = matrix.get(e.id) ?? [];
    const sum = summarize(days);
    // Days of an unfinished month that have not happened yet count as worked.
    const futurePresent = days.filter((d) => d.code === "-" && d.employed && d.isWorkingDay).length;
    const notEmployedDays = days.filter((d) => !d.employed).length;
    const notEmployedWorkingDays = days.filter((d) => !d.employed && !d.holiday && !weekend.has(dow(d.date))).length;

    let monthsRemainingAfter = 11 - fyIndex;
    if (e.exitDate) {
      const untilExit = (e.exitDate.getUTCFullYear() - year) * 12 + (e.exitDate.getUTCMonth() + 1 - month);
      monthsRemainingAfter = Math.max(0, Math.min(monthsRemainingAfter, untilExit));
    }
    const p = prior.get(e.id);

    const r: PayslipResult = computePayslip({
      daysInMonth: dim,
      policy: settings,
      employee: e,
      structure: {
        basic: st.basic,
        lines: st.lines
          .map((l) => ({ code: l.component.code, name: l.component.name, type: l.component.type, amount: l.amount, taxable: l.component.taxable, sortOrder: l.component.sortOrder }))
          .sort((x, y) => x.sortOrder - y.sortOrder || x.name.localeCompare(y.name)),
      },
      attendance: {
        notEmployedDays, notEmployedWorkingDays, workingDays: sum.workingDays, present: sum.present + futurePresent,
        absent: sum.absent, paidLeave: sum.paidLeave, unpaidLeave: sum.unpaidLeave, lateCount: sum.lateCount, approvedOvertimeMinutes: sum.approvedOvertimeMinutes,
      },
      adjustments: adjOf.get(e.id) ?? [],
      expenses: claimOf.get(e.id) ?? [],
      loans: (loanOf.get(e.id) ?? []).map((l) => ({ id: l.id, type: l.type, installmentAmount: l.installmentAmount, balance: round2(l.balance - (pendingLoan.get(l.id) ?? 0)) })),
      tax: settings.taxEnabled && e.taxApplicable && slabs.length ? { slabs, priorTaxable: p?.taxable ?? 0, priorTax: p?.tax ?? 0, monthsRemainingAfter } : null,
    });

    const payslipId = randomUUID();
    slipRows.push({
      id: payslipId, companyId, runId, employeeId: e.id, month, year,
      basic: r.basic, grossSalary: r.grossSalary, totalEarnings: r.totalEarnings, totalDeductions: r.totalDeductions, netPay: r.netPay,
      daysInPeriod: r.daysInPeriod, workingDays: r.workingDays, paidDays: r.paidDays, presentDays: r.presentDays, absentDays: r.absentDays,
      paidLeaveDays: r.paidLeaveDays, unpaidLeaveDays: r.unpaidLeaveDays, lateCount: r.lateCount, overtimeHours: r.overtimeHours,
      incomeTax: r.incomeTax, eobiEmployer: r.eobiEmployer, pfEmployer: r.pfEmployer,
      designation: e.designation?.title ?? null, department: e.department?.name ?? null,
      paymentMode: e.paymentMode, bankName: e.bankName, accountNumber: e.iban || e.accountNumber || null, note: r.note,
    });
    for (const l of r.lines) lineRows.push({ payslipId, type: l.type, code: l.code, name: l.name, amount: l.amount, sortOrder: l.sortOrder });
    if (r.adjustmentIds.length) adjLinks.push({ payslipId, ids: r.adjustmentIds });
    if (r.expenseIds.length) claimLinks.push({ payslipId, ids: r.expenseIds });
    if (r.capped) cappedNames.push(`${fullName(e)} (${e.code})`);
    totalGross += r.totalEarnings; totalDeductions += r.totalDeductions; totalNet += r.netPay; employerExtra += r.eobiEmployer + r.pfEmployer;
  }
  if (cappedNames.length) warnings.push(`Deductions were capped so net pay is not negative for: ${listNames(cappedNames)}.`);

  const totals = {
    employeeCount: slipRows.length, totalGross: round2(totalGross), totalDeductions: round2(totalDeductions), totalNet: round2(totalNet),
    totalEmployerCost: round2(totalGross + employerExtra), note: warnings.length ? warnings.join("\n") : null,
  };

  // ── Persist atomically ──
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  if (existing) {
    ops.push(db.payrollAdjustment.updateMany({ where: { companyId, payslip: { runId } }, data: { payslipId: null } }));
    ops.push(db.expenseClaim.updateMany({ where: { companyId, payslip: { runId } }, data: { payslipId: null } }));
    ops.push(db.payslip.deleteMany({ where: { runId } }));
    ops.push(db.payrollRun.update({ where: { id: runId }, data: { ...totals, createdByName: actorName ?? existing.createdByName, approvedByName: null, approvedAt: null, paidAt: null } }));
  } else {
    ops.push(db.payrollRun.create({ data: { id: runId, companyId, month, year, status: "DRAFT", createdByName: actorName ?? "System", ...totals } }));
  }
  ops.push(db.payslip.createMany({ data: slipRows }));
  ops.push(db.payslipLine.createMany({ data: lineRows }));
  for (const a of adjLinks) ops.push(db.payrollAdjustment.updateMany({ where: { id: { in: a.ids } }, data: { payslipId: a.payslipId } }));
  for (const c of claimLinks) ops.push(db.expenseClaim.updateMany({ where: { id: { in: c.ids } }, data: { payslipId: c.payslipId } }));
  try {
    await db.$transaction(ops);
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") throw new UserError(`Payroll for ${label} is already being generated. Please refresh the page.`);
    throw e;
  }
  return db.payrollRun.findUniqueOrThrow({ where: { id: runId } });
}

/** DRAFT → APPROVED. Locks the numbers; employees can now see their payslips. */
export async function approvePayroll(runId: string, actorName: string): Promise<PayrollRun> {
  const run = await db.payrollRun.findUnique({ where: { id: runId } });
  if (!run) throw new UserError("Payroll run not found.");
  if (run.status !== "DRAFT") throw new UserError(`This payroll is already ${run.status.toLowerCase()}.`);
  if (run.employeeCount === 0) throw new UserError("This payroll has no payslips. Recalculate it before approving.");
  const done = await db.payrollRun.updateMany({ where: { id: runId, status: "DRAFT" }, data: { status: "APPROVED", approvedByName: actorName, approvedAt: new Date() } });
  if (done.count === 0) throw new UserError("This payroll was changed by someone else. Please refresh the page.");
  return db.payrollRun.findUniqueOrThrow({ where: { id: runId } });
}

/**
 * APPROVED → PAID: marks payslips paid, books loan repayments (closing loans that reach zero),
 * marks reimbursed expense claims and tells every employee that the payslip is available.
 */
export async function markPayrollPaid(runId: string, actorName: string): Promise<PayrollRun> {
  const run = await db.payrollRun.findUnique({ where: { id: runId } });
  if (!run) throw new UserError("Payroll run not found.");
  if (run.status === "PAID") throw new UserError("This payroll is already marked as paid.");
  if (run.status !== "APPROVED") throw new UserError("Approve the payroll before marking it as paid.");
  const label = `${monthName(run.month)} ${run.year}`;
  const now = new Date();

  const closedLoans: { employeeId: string; type: string }[] = [];
  await db.$transaction(async (tx) => {
    const claimed = await tx.payrollRun.updateMany({ where: { id: runId, status: "APPROVED" }, data: { status: "PAID", paidAt: now } });
    if (claimed.count === 0) throw new UserError("This payroll was changed by someone else. Please refresh the page.");
    await tx.payslip.updateMany({ where: { runId }, data: { isPaid: true } });

    const loanLines = await tx.payslipLine.findMany({ where: { payslip: { runId }, code: { startsWith: LINE.LOAN_PREFIX } }, select: { payslipId: true, code: true, amount: true } });
    if (loanLines.length) {
      const loans = await tx.loan.findMany({ where: { companyId: run.companyId, id: { in: loanLines.map((l) => l.code.slice(LINE.LOAN_PREFIX.length)) } } });
      const balance = new Map(loans.map((l) => [l.id, l.balance]));
      const repayments: Prisma.LoanRepaymentCreateManyInput[] = [];
      for (const line of loanLines) {
        const loanId = line.code.slice(LINE.LOAN_PREFIX.length);
        const bal = balance.get(loanId);
        if (bal == null) continue;
        const amount = round2(Math.min(line.amount, Math.max(0, bal)));
        if (amount <= 0) continue;
        balance.set(loanId, round2(bal - amount));
        repayments.push({ loanId, amount, month: run.month, year: run.year, method: "PAYROLL", payslipId: line.payslipId, note: `Payroll ${label}` });
      }
      if (repayments.length) await tx.loanRepayment.createMany({ data: repayments });
      for (const loan of loans) {
        const bal = balance.get(loan.id)!;
        if (bal === loan.balance) continue;
        const closed = bal <= 0 && loan.status === "ACTIVE";
        await tx.loan.update({ where: { id: loan.id }, data: { balance: Math.max(0, bal), ...(closed ? { status: "CLOSED" as const } : {}) } });
        if (closed) closedLoans.push({ employeeId: loan.employeeId, type: loan.type });
      }
    }
    await tx.expenseClaim.updateMany({ where: { companyId: run.companyId, status: "APPROVED", payslip: { runId } }, data: { status: "REIMBURSED", reimbursedAt: now } });
  }, { timeout: 30_000 });

  // Notifications (outside the transaction; a failure here must not undo the payment).
  try {
    const slips = await db.payslip.findMany({ where: { runId }, select: { id: true, employee: { select: { id: true, userId: true } } } });
    const notes = slips.filter((p) => p.employee.userId).map((p) => ({
      userId: p.employee.userId!, title: `Your payslip for ${label} is available`, body: "Your salary has been processed. Open the payslip to see the full breakdown.",
      link: `/payroll/payslips/${p.id}`, type: "SUCCESS",
    }));
    const userOf = new Map(slips.map((p) => [p.employee.id, p.employee.userId]));
    for (const c of closedLoans) {
      const userId = userOf.get(c.employeeId);
      if (userId) notes.push({ userId, title: `Your ${c.type === "ADVANCE" ? "salary advance" : "loan"} is fully repaid`, body: `The final instalment was deducted in the ${label} payroll.`, link: "/loans", type: "SUCCESS" });
    }
    if (notes.length) await db.notification.createMany({ data: notes });
  } catch (e) {
    console.error("[payroll] notify", e);
  }
  void actorName;
  return db.payrollRun.findUniqueOrThrow({ where: { id: runId } });
}

/** Deletes a DRAFT run, releasing the adjustments and expense claims linked to its payslips. */
export async function deletePayrollRun(runId: string): Promise<void> {
  const run = await db.payrollRun.findUnique({ where: { id: runId } });
  if (!run) throw new UserError("Payroll run not found.");
  if (run.status !== "DRAFT") throw new UserError("Only a draft payroll can be deleted.");
  await db.$transaction([
    db.payrollAdjustment.updateMany({ where: { companyId: run.companyId, payslip: { runId } }, data: { payslipId: null } }),
    db.expenseClaim.updateMany({ where: { companyId: run.companyId, payslip: { runId } }, data: { payslipId: null } }),
    db.payrollRun.deleteMany({ where: { id: runId, status: "DRAFT" } }),
  ]);
}
