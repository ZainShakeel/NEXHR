import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { dayOf, ymd } from "@/lib/dates";
import { csvResponse, fullName, round2, toCsv } from "@/lib/format";
import { loanFilter, ym } from "@/lib/loans";

/** CSV of the admin "All loans" list (honours the same q / status / type filters). */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (!isAdmin(s)) return new Response("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const tz = s.company.timezone;
  const loans = await db.loan.findMany({
    where: loanFilter(s.companyId, sp), orderBy: { createdAt: "desc" },
    include: { repayments: { select: { amount: true } }, employee: { select: { firstName: true, lastName: true, code: true } } },
  });
  const rows = loans.map((l) => {
    const live = l.status === "ACTIVE" || l.status === "CLOSED";
    return [
      l.employee.code, fullName(l.employee), l.type, l.status, l.amount, l.installments, l.installmentAmount, ym(l.startYear, l.startMonth),
      live ? l.balance : "", round2(l.repayments.reduce((a, r) => a + r.amount, 0)), l.reason, l.decidedByName,
      l.decidedAt ? ymd(dayOf(l.decidedAt, tz)) : "", l.decisionNote, ymd(dayOf(l.createdAt, tz)),
    ];
  });
  const headers = ["Employee code", "Employee", "Type", "Status", "Amount", "Instalments", "Instalment amount", "Start month", "Balance", "Repaid", "Reason", "Decided by", "Decided on", "Decision note", "Requested on"];
  return csvResponse(`loans-${ymd(dayOf(new Date(), tz))}.csv`, toCsv(headers, rows));
}
