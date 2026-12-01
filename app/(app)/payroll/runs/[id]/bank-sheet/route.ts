import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { monthName } from "@/lib/dates";
import { csvResponse, fullName, humanize, round2, toCsv } from "@/lib/format";

/** Bank transfer sheet: bank-mode employees with account details, followed by the cash / cheque list. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Please sign in.", { status: 401 });
  if (!isAdmin(s)) return new Response("You do not have permission to export payroll.", { status: 403 });
  const { id } = await params;
  const run = await db.payrollRun.findFirst({ where: { id, companyId: s.companyId } });
  if (!run) return new Response("Payroll run not found.", { status: 404 });

  const slips = await db.payslip.findMany({
    where: { runId: run.id, companyId: s.companyId },
    include: { employee: { select: { code: true, firstName: true, lastName: true, accountTitle: true, accountNumber: true, iban: true } } },
    orderBy: { employee: { code: "asc" } },
  });
  const bank = slips.filter((p) => p.paymentMode === "BANK");
  const other = slips.filter((p) => p.paymentMode !== "BANK");
  const total = (list: typeof slips) => round2(list.reduce((a, p) => a + p.netPay, 0));

  const rows: (string | number | null)[][] = bank.map((p) => [
    p.employee.code, fullName(p.employee), p.bankName ?? "", p.employee.accountTitle ?? fullName(p.employee),
    p.accountNumber ?? p.employee.iban ?? p.employee.accountNumber ?? "", p.netPay,
  ]);
  rows.push(["", "", "", "", `Total bank transfers (${bank.length})`, total(bank)]);
  if (other.length) {
    rows.push([], ["Cash / cheque payments"], ["Employee code", "Name", "Payment mode", "", "", "Net amount"]);
    for (const p of other) rows.push([p.employee.code, fullName(p.employee), humanize(p.paymentMode), "", "", p.netPay]);
    rows.push(["", "", "", "", `Total cash / cheque (${other.length})`, total(other)]);
  }
  const csv = toCsv(["Employee code", "Name", "Bank", "Account title", "Account number / IBAN", "Net amount"], rows);
  return csvResponse(`bank-transfer-${monthName(run.month).toLowerCase()}-${run.year}.csv`, csv);
}
