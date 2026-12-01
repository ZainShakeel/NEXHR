import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { fmtDateTime } from "@/lib/dates";
import { csvResponse, toCsv } from "@/lib/format";
import { auditFilters, auditWhere } from "../query";

export const dynamic = "force-dynamic";

/** CSV export of the audit log with the same filters as the page (admins only, newest first, up to 10,000 rows). */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (!isAdmin(s) || s.company.status === "SUSPENDED" || s.company.status === "CANCELLED") return new Response("Forbidden", { status: 403 });
  const tz = s.company.timezone;
  const filters = auditFilters(Object.fromEntries(new URL(req.url).searchParams));
  const rows = await db.auditLog.findMany({ where: auditWhere(s.companyId, filters, tz), orderBy: { createdAt: "desc" }, take: 10_000 });
  return csvResponse("audit-log.csv", toCsv(
    ["Date & time", "User", "Action", "Entity", "Record id", "Summary"],
    rows.map((r) => [fmtDateTime(r.createdAt, tz), r.userName ?? "System", r.action, r.entity, r.entityId ?? "", r.summary]),
  ));
}
