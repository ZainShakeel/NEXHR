import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { monthName } from "@/lib/dates";
import { csvResponse, fullName, humanize, round2, toCsv } from "@/lib/format";
import { lineLabel } from "@/lib/payroll/calc";

/** Payroll register: one row per employee, every earning / deduction component as its own column. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Please sign in.", { status: 401 });
  if (!isAdmin(s)) return new Response("You do not have permission to export payroll.", { status: 403 });
  const { id } = await params;
  const run = await db.payrollRun.findFirst({ where: { id, companyId: s.companyId } });
  if (!run) return new Response("Payroll run not found.", { status: 404 });

  const slips = await db.payslip.findMany({
    where: { runId: run.id, companyId: s.companyId },
    include: { employee: { select: { code: true, firstName: true, lastName: true, cnic: true } }, lines: true },
    orderBy: { employee: { code: "asc" } },
  });

  // Column order follows the payslip line order (lowest sortOrder seen for each label).
  const columns = (type: "EARNING" | "DEDUCTION") => {
    const order = new Map<string, number>();
    for (const p of slips) for (const l of p.lines) if (l.type === type) {
      const key = lineLabel(l);
      order.set(key, Math.min(order.get(key) ?? Infinity, l.sortOrder));
    }
    return [...order.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([k]) => k);
  };
  const earnCols = columns("EARNING"), dedCols = columns("DEDUCTION");
  const headers = [
    "Employee code", "Name", "CNIC", "Department", "Designation", "Payment mode", "Days in period", "Paid days", "Present", "Absent", "Paid leave", "Unpaid leave", "Lates", "Overtime hours",
    "Contracted gross", ...earnCols, "Total earnings", ...dedCols.map((c) => (earnCols.includes(c) ? `${c} (deduction)` : c)), "Total deductions", "Net pay", "Employer EOBI", "Employer PF",
  ];
  const totals = new Array<number>(headers.length).fill(0);
  const firstMoney = 14;
  const rows = slips.map((p) => {
    const amount = (type: string, col: string) => round2(p.lines.filter((l) => l.type === type && lineLabel(l) === col).reduce((a, l) => a + l.amount, 0));
    const row: (string | number)[] = [
      p.employee.code, fullName(p.employee), p.employee.cnic ?? "", p.department ?? "", p.designation ?? "", humanize(p.paymentMode),
      p.daysInPeriod, p.paidDays, p.presentDays, p.absentDays, p.paidLeaveDays, p.unpaidLeaveDays, p.lateCount, p.overtimeHours,
      p.grossSalary, ...earnCols.map((c) => amount("EARNING", c)), p.totalEarnings, ...dedCols.map((c) => amount("DEDUCTION", c)), p.totalDeductions, p.netPay, p.eobiEmployer, p.pfEmployer,
    ];
    for (let i = firstMoney; i < row.length; i++) totals[i] += Number(row[i]) || 0;
    return row;
  });
  const totalRow: (string | number)[] = headers.map((_, i) => (i === 0 ? "TOTAL" : i === 1 ? `${slips.length} employees` : i < firstMoney ? "" : round2(totals[i])));
  return csvResponse(`payroll-register-${monthName(run.month).toLowerCase()}-${run.year}.csv`, toCsv(headers, [...rows, totalRow]));
}
