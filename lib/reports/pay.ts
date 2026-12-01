import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { fiscalYearOf, fmtDate, monthName } from "@/lib/dates";
import { fullName, humanize, money, num, round2 } from "@/lib/format";
import { empWhere, pct, sum, type Column, type ReportCtx, type ReportResult, type Row } from "./types";

const who = (e: { id: string; code: string; firstName: string; lastName: string; department: { name: string } | null }): Row => ({ _href: `/people/${e.id}`, employee: fullName(e), code: e.code, department: e.department?.name ?? "—" });
const EMP = { select: { id: true, code: true, firstName: true, lastName: true, department: { select: { name: true } } } } as const;

export async function payrollReport(c: ReportCtx): Promise<ReportResult> {
  const [runs, taxByRun] = await Promise.all([
    db.payrollRun.findMany({ where: { companyId: c.companyId, year: c.year }, orderBy: { month: "asc" } }),
    db.payslip.groupBy({ by: ["runId"], where: { companyId: c.companyId, year: c.year }, _sum: { incomeTax: true } }),
  ]);
  const tax = new Map(taxByRun.map((t) => [t.runId, t._sum.incomeTax ?? 0]));
  const month = c.monthOfYear ?? runs.at(-1)?.month ?? null;
  const byDept = month ? await db.payslip.groupBy({
    by: ["department"], where: { companyId: c.companyId, year: c.year, month },
    _count: { _all: true }, _sum: { totalEarnings: true, totalDeductions: true, incomeTax: true, netPay: true, eobiEmployer: true, pfEmployer: true },
  }) : [];
  const t = (f: (r: (typeof runs)[number]) => number) => round2(sum(runs, f));
  const totalTax = round2(sum(runs, (r) => tax.get(r.id) ?? 0));
  const moneyCols = (first: Column[]): Column[] => [...first, { key: "gross", label: "Gross", fmt: "money" }, { key: "deductions", label: "Deductions", fmt: "money" }, { key: "tax", label: "Income tax", fmt: "money" }, { key: "net", label: "Net pay", fmt: "money" }, { key: "cost", label: "Employer cost", fmt: "money" }];
  const deptRows = byDept.map((d) => {
    const gross = d._sum.totalEarnings ?? 0;
    return { department: d.department ?? "No department", employees: d._count._all, gross: round2(gross), deductions: round2(d._sum.totalDeductions ?? 0), tax: round2(d._sum.incomeTax ?? 0), net: round2(d._sum.netPay ?? 0), cost: round2(gross + (d._sum.eobiEmployer ?? 0) + (d._sum.pfEmployer ?? 0)) };
  }).sort((a, b) => b.net - a.net);
  const dsum = (k: "employees" | "gross" | "deductions" | "tax" | "net" | "cost") => round2(sum(deptRows, (r) => r[k]));
  return {
    stats: [
      { label: `Gross pay ${c.year}`, value: money(t((r) => r.totalGross), c.currency), hint: `${runs.length} payroll run${runs.length === 1 ? "" : "s"}` },
      { label: "Deductions", value: money(t((r) => r.totalDeductions), c.currency) },
      { label: "Income tax", value: money(totalTax, c.currency) },
      { label: "Net pay", value: money(t((r) => r.totalNet), c.currency) },
      { label: "Employer cost", value: money(t((r) => r.totalEmployerCost), c.currency) },
    ],
    charts: [{
      type: "bar", title: `Payroll by month — ${c.year}`,
      data: runs.map((r) => ({ name: monthName(r.month).slice(0, 3), gross: round2(r.totalGross), net: round2(r.totalNet) })),
      xKey: "name", series: [{ key: "gross", label: "Gross" }, { key: "net", label: "Net pay" }],
    }],
    tables: [
      {
        key: "months", title: `Year view — ${c.year}`, empty: `No payroll has been run for ${c.year}.`,
        columns: moneyCols([{ key: "month", label: "Month" }, { key: "status", label: "Status" }, { key: "employees", label: "Employees", fmt: "num" }]),
        rows: runs.map((r) => ({ month: `${monthName(r.month)} ${r.year}`, status: humanize(r.status), employees: r.employeeCount, gross: round2(r.totalGross), deductions: round2(r.totalDeductions), tax: round2(tax.get(r.id) ?? 0), net: round2(r.totalNet), cost: round2(r.totalEmployerCost) })),
        totals: runs.length ? { month: "Total", gross: t((r) => r.totalGross), deductions: t((r) => r.totalDeductions), tax: totalTax, net: t((r) => r.totalNet), cost: t((r) => r.totalEmployerCost) } : undefined,
      },
      {
        key: "departments", title: month ? `By department — ${monthName(month)} ${c.year}` : "By department", description: "Employer cost = gross earnings plus employer EOBI and provident fund contributions.",
        empty: month ? `No payslips for ${monthName(month)} ${c.year}.` : "Run a payroll to see the department breakdown.",
        columns: moneyCols([{ key: "department", label: "Department" }, { key: "employees", label: "Employees", fmt: "num" }]),
        rows: deptRows,
        totals: deptRows.length ? { department: "Total", employees: dsum("employees"), gross: dsum("gross"), deductions: dsum("deductions"), tax: dsum("tax"), net: dsum("net"), cost: dsum("cost") } : undefined,
      },
    ],
  };
}

export async function salaryRegisterReport(c: ReportCtx): Promise<ReportResult> {
  const sm = c.fiscalStartMonth;
  const period: Prisma.PayslipWhereInput = sm === 1 ? { year: c.fy } : { OR: [{ year: c.fy, month: { gte: sm } }, { year: c.fy + 1, month: { lt: sm } }] };
  const slips = await db.payslip.findMany({
    where: { companyId: c.companyId, ...period, run: { status: { in: ["APPROVED", "PAID"] } }, employee: empWhere(c) },
    select: {
      employeeId: true, totalEarnings: true, totalDeductions: true, netPay: true, incomeTax: true, eobiEmployer: true, pfEmployer: true,
      employee: { select: { id: true, code: true, firstName: true, lastName: true, cnic: true, ntn: true, department: { select: { name: true } } } },
      lines: { where: { type: "DEDUCTION", OR: [{ code: { contains: "EOBI", mode: "insensitive" } }, { name: { contains: "EOBI", mode: "insensitive" } }] }, select: { amount: true } },
    },
  });
  const map = new Map<string, { row: Row; months: number; gross: number; tax: number; eobi: number; eobiEmployer: number; deductions: number; net: number }>();
  for (const p of slips) {
    const m = map.get(p.employeeId) ?? { row: { ...who(p.employee), cnic: p.employee.cnic ?? "", ntn: p.employee.ntn ?? "" }, months: 0, gross: 0, tax: 0, eobi: 0, eobiEmployer: 0, deductions: 0, net: 0 };
    m.months++; m.gross += p.totalEarnings; m.tax += p.incomeTax; m.eobi += sum(p.lines, (l) => l.amount); m.eobiEmployer += p.eobiEmployer; m.deductions += p.totalDeductions; m.net += p.netPay;
    map.set(p.employeeId, m);
  }
  const rows = [...map.values()].sort((a, b) => String(a.row.employee).localeCompare(String(b.row.employee)))
    .map((m) => ({ ...m.row, months: m.months, gross: round2(m.gross), tax: round2(m.tax), eobi: round2(m.eobi), eobiEmployer: round2(m.eobiEmployer), deductions: round2(m.deductions), net: round2(m.net), rate: pct(m.tax, m.gross) }));
  const t = (k: "gross" | "tax" | "eobi" | "eobiEmployer" | "deductions" | "net") => round2(sum(rows, (r) => r[k]));
  const label = fiscalYearOf(c.fy, sm, sm);
  return {
    note: "Only approved and paid payroll runs are included; draft runs are left out because nothing has been deducted yet.",
    stats: [
      { label: `Gross pay FY ${label}`, value: money(t("gross"), c.currency), hint: `${rows.length} employee${rows.length === 1 ? "" : "s"}` },
      { label: "Income tax deducted", value: money(t("tax"), c.currency) },
      { label: "EOBI (employee)", value: money(t("eobi"), c.currency) },
      { label: "EOBI (employer)", value: money(t("eobiEmployer"), c.currency) },
      { label: "Net paid", value: money(t("net"), c.currency) },
    ],
    tables: [{
      key: "register", title: `Salary and tax register — FY ${label}`, description: `${monthName(sm)} ${c.fy} to ${monthName(((sm + 10) % 12) + 1)} ${sm === 1 ? c.fy : c.fy + 1}, fiscal year to date.`,
      empty: "No finalised payslips in this fiscal year.",
      columns: [
        { key: "employee", label: "Employee" }, { key: "code", label: "Code" }, { key: "department", label: "Department" }, { key: "cnic", label: "CNIC" }, { key: "ntn", label: "NTN" },
        { key: "months", label: "Months", fmt: "num" }, { key: "gross", label: "Gross (YTD)", fmt: "money" }, { key: "tax", label: "Income tax", fmt: "money" }, { key: "rate", label: "Tax %", fmt: "pct" },
        { key: "eobi", label: "EOBI employee", fmt: "money" }, { key: "eobiEmployer", label: "EOBI employer", fmt: "money" }, { key: "deductions", label: "All deductions", fmt: "money" }, { key: "net", label: "Net paid", fmt: "money" },
      ],
      rows,
      totals: rows.length ? { employee: "Total", gross: t("gross"), tax: t("tax"), rate: pct(t("tax"), t("gross")), eobi: t("eobi"), eobiEmployer: t("eobiEmployer"), deductions: t("deductions"), net: t("net") } : undefined,
    }],
  };
}

export async function loansReport(c: ReportCtx): Promise<ReportResult> {
  const [loans, pending] = await Promise.all([
    db.loan.findMany({ where: { companyId: c.companyId, status: "ACTIVE", employee: empWhere(c) }, include: { employee: EMP }, orderBy: { balance: "desc" } }),
    db.loan.aggregate({ where: { companyId: c.companyId, status: "PENDING", employee: empWhere(c) }, _count: { _all: true }, _sum: { amount: true } }),
  ]);
  const principal = round2(sum(loans, (l) => l.amount)), outstanding = round2(sum(loans, (l) => l.balance));
  const types = ["LOAN", "ADVANCE", ...new Set(loans.map((l) => l.type).filter((t) => t !== "LOAN" && t !== "ADVANCE"))];
  const typeRows = types.map((t) => { const list = loans.filter((l) => l.type === t); return { type: humanize(t), count: list.length, principal: round2(sum(list, (l) => l.amount)), repaid: round2(sum(list, (l) => l.amount - l.balance)), balance: round2(sum(list, (l) => l.balance)) }; }).filter((r) => r.count > 0);
  return {
    stats: [
      { label: "Active loans & advances", value: num(loans.length), hint: `${new Set(loans.map((l) => l.employeeId)).size} employees` },
      { label: "Principal issued", value: money(principal, c.currency) },
      { label: "Recovered", value: money(round2(principal - outstanding), c.currency), hint: `${num(pct(principal - outstanding, principal), 1)}% of principal` },
      { label: "Outstanding", value: money(outstanding, c.currency) },
      { label: "Pending requests", value: num(pending._count._all), hint: pending._count._all ? money(pending._sum.amount ?? 0, c.currency) : undefined },
    ],
    tables: [
      {
        key: "loans", title: "Outstanding loans and advances", empty: "No active loans or advances.",
        columns: [
          { key: "employee", label: "Employee" }, { key: "code", label: "Code" }, { key: "department", label: "Department" }, { key: "type", label: "Type" }, { key: "start", label: "Deduction from" },
          { key: "amount", label: "Amount", fmt: "money" }, { key: "installment", label: "Installment", fmt: "money" }, { key: "repaid", label: "Repaid", fmt: "money" }, { key: "balance", label: "Balance", fmt: "money" }, { key: "left", label: "Installments left", fmt: "num" },
        ],
        rows: loans.map((l) => ({ ...who(l.employee), type: humanize(l.type), start: `${monthName(l.startMonth).slice(0, 3)} ${l.startYear}`, amount: l.amount, installment: l.installmentAmount, repaid: round2(l.amount - l.balance), balance: l.balance, left: l.installmentAmount > 0 ? Math.ceil(l.balance / l.installmentAmount) : 0 })),
        totals: loans.length ? { employee: "Total", amount: principal, repaid: round2(principal - outstanding), balance: outstanding } : undefined,
      },
      {
        key: "types", title: "Summary by type", empty: "No active loans or advances.",
        columns: [{ key: "type", label: "Type" }, { key: "count", label: "Count", fmt: "num" }, { key: "principal", label: "Principal", fmt: "money" }, { key: "repaid", label: "Repaid", fmt: "money" }, { key: "balance", label: "Outstanding", fmt: "money" }],
        rows: typeRows,
      },
    ],
  };
}

export async function expensesReport(c: ReportCtx): Promise<ReportResult> {
  const claims = await db.expenseClaim.findMany({
    where: { companyId: c.companyId, expenseDate: { gte: c.from, lte: c.to }, employee: empWhere(c) },
    include: { employee: EMP, category: { select: { name: true } } }, orderBy: { expenseDate: "desc" },
  });
  const amt = (list: typeof claims) => round2(sum(list, (x) => x.amount));
  const st = (s: string[]) => claims.filter((x) => s.includes(x.status));
  const cats = [...new Set(claims.map((x) => x.category.name))].map((name) => {
    const list = claims.filter((x) => x.category.name === name);
    return { category: name, claims: list.length, amount: amt(list), approved: amt(list.filter((x) => x.status === "APPROVED" || x.status === "REIMBURSED")), pending: amt(list.filter((x) => x.status === "PENDING")), rejected: amt(list.filter((x) => x.status === "REJECTED")) };
  }).sort((a, b) => b.amount - a.amount);
  const statuses = ["PENDING", "APPROVED", "REIMBURSED", "REJECTED", "CANCELLED"].map((s) => ({ status: humanize(s), claims: st([s]).length, amount: amt(st([s])), share: pct(amt(st([s])), amt(claims)) })).filter((r) => r.claims > 0);
  return {
    stats: [
      { label: "Claims", value: num(claims.length), hint: `${new Set(claims.map((x) => x.employeeId)).size} employees` },
      { label: "Total claimed", value: money(amt(claims), c.currency) },
      { label: "Approved / reimbursed", value: money(amt(st(["APPROVED", "REIMBURSED"])), c.currency) },
      { label: "Pending approval", value: money(amt(st(["PENDING"])), c.currency), hint: `${st(["PENDING"]).length} claims` },
      { label: "Rejected", value: money(amt(st(["REJECTED"])), c.currency) },
    ],
    charts: [
      { type: "bar", title: "Claimed amount by category", data: cats.map((x) => ({ name: x.category, approved: x.approved, pending: x.pending })), xKey: "name", series: [{ key: "approved", label: "Approved / reimbursed" }, { key: "pending", label: "Pending", color: "#f59e0b" }] },
      { type: "donut", title: "Claims by status", data: statuses.map((x) => ({ name: x.status, claims: x.claims })), xKey: "name", series: [{ key: "claims", label: "Claims" }] },
    ],
    tables: [
      {
        key: "categories", title: "By category", empty: "No expense claims in this period.",
        columns: [{ key: "category", label: "Category" }, { key: "claims", label: "Claims", fmt: "num" }, { key: "amount", label: "Claimed", fmt: "money" }, { key: "approved", label: "Approved / reimbursed", fmt: "money" }, { key: "pending", label: "Pending", fmt: "money" }, { key: "rejected", label: "Rejected", fmt: "money" }],
        rows: cats,
        totals: cats.length ? { category: "Total", claims: claims.length, amount: amt(claims), approved: amt(st(["APPROVED", "REIMBURSED"])), pending: amt(st(["PENDING"])), rejected: amt(st(["REJECTED"])) } : undefined,
      },
      {
        key: "statuses", title: "By status", empty: "No expense claims in this period.",
        columns: [{ key: "status", label: "Status" }, { key: "claims", label: "Claims", fmt: "num" }, { key: "amount", label: "Amount", fmt: "money" }, { key: "share", label: "Share", fmt: "pct" }],
        rows: statuses,
      },
      {
        key: "claims", title: "Claims", empty: "No expense claims in this period.",
        columns: [{ key: "date", label: "Date" }, { key: "employee", label: "Employee" }, { key: "department", label: "Department" }, { key: "category", label: "Category" }, { key: "title", label: "Title" }, { key: "status", label: "Status" }, { key: "amount", label: "Amount", fmt: "money" }],
        rows: claims.map((x) => ({ date: fmtDate(x.expenseDate), employee: fullName(x.employee), department: x.employee.department?.name ?? "—", category: x.category.name, title: x.title, status: humanize(x.status), amount: x.amount })),
      },
    ],
  };
}
