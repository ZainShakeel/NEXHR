import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { dayOf, ymd } from "@/lib/dates";
import { csvResponse, fullName, toCsv } from "@/lib/format";
import { assetFilter } from "@/lib/assets";

/** CSV of the asset inventory (honours the same q / status / category filters). */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (!isAdmin(s)) return new Response("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const tz = s.company.timezone;
  const assets = await db.asset.findMany({
    where: assetFilter(s.companyId, sp), orderBy: { tag: "asc" },
    include: {
      assignedTo: { select: { firstName: true, lastName: true, code: true } },
      assignments: { where: { returnedAt: null }, orderBy: { assignedAt: "desc" }, take: 1, select: { assignedAt: true } },
    },
  });
  const rows = assets.map((a) => [
    a.tag, a.name, a.category, a.serialNumber, a.status, a.condition, ymd(a.purchaseDate), a.cost,
    a.assignedTo ? fullName(a.assignedTo) : "", a.assignedTo?.code ?? "", a.assignedTo && a.assignments[0] ? ymd(dayOf(a.assignments[0].assignedAt, tz)) : "", a.notes,
  ]);
  const headers = ["Tag", "Name", "Category", "Serial number", "Status", "Condition", "Purchase date", "Cost", "Assigned to", "Employee code", "Assigned on", "Notes"];
  return csvResponse(`assets-${ymd(dayOf(new Date(), tz))}.csv`, toCsv(headers, rows));
}
