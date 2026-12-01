import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { dayOf, ymd } from "@/lib/dates";
import { csvResponse, fullName, toCsv } from "@/lib/format";
import { claimFilter, payoutState } from "@/lib/expenses";

/** CSV of the admin "All claims" list (honours the same q / status / category / month filters). */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (!isAdmin(s)) return new Response("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const tz = s.company.timezone;
  const claims = await db.expenseClaim.findMany({
    where: claimFilter(s.companyId, sp), orderBy: { createdAt: "desc" },
    include: { category: { select: { name: true } }, employee: { select: { firstName: true, lastName: true, code: true } } },
  });
  const day = (d: Date | null) => (d ? ymd(dayOf(d, tz)) : "");
  const rows = claims.map((c) => [
    c.employee.code, fullName(c.employee), c.category.name, c.title, c.amount, ymd(c.expenseDate), c.status,
    c.viaPayroll ? "Payroll" : "Manual", payoutState(c)?.label ?? "", c.description, c.fileId ? "Yes" : "No",
    c.decidedByName, day(c.decidedAt), c.decisionNote, day(c.reimbursedAt), day(c.createdAt),
  ]);
  const headers = ["Employee code", "Employee", "Category", "Title", "Amount", "Expense date", "Status", "Reimbursement", "Payout", "Description", "Receipt", "Decided by", "Decided on", "Decision note", "Reimbursed on", "Submitted on"];
  return csvResponse(`expense-claims-${day(new Date())}.csv`, toCsv(headers, rows));
}
