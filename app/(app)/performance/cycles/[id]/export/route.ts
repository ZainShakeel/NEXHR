import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { fmtDateTime, ymd } from "@/lib/dates";
import { csvResponse, fullName, humanize, slugify, toCsv } from "@/lib/format";
import { parseCompetencies } from "@/lib/performance";

/** CSV export of every review in a cycle (admins only). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (!isAdmin(s)) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  const cycle = await db.reviewCycle.findFirst({ where: { id, companyId: s.companyId } });
  if (!cycle) return new Response("Not found", { status: 404 });
  const reviews = await db.review.findMany({
    where: { cycleId: cycle.id, companyId: s.companyId },
    include: {
      employee: { select: { firstName: true, lastName: true, code: true, department: { select: { name: true } }, designation: { select: { title: true } } } },
      reviewer: { select: { firstName: true, lastName: true } },
    },
    orderBy: { employee: { code: "asc" } },
  });
  const tz = s.company.timezone;
  const compNames = parseCompetencies(null).map((c) => c.name);
  const headers = [
    "Employee code", "Employee", "Department", "Designation", "Reviewer", "Status", "Self rating", "Manager rating", "Final rating",
    ...compNames.flatMap((n) => [`${n} (self)`, `${n} (manager)`]),
    "Achievements", "Self comments", "Manager comments", "Areas for improvement", "Submitted at", "Completed at",
  ];
  const rows = reviews.map((r) => {
    const comps = parseCompetencies(r.competencies);
    return [
      r.employee.code, fullName(r.employee), r.employee.department?.name ?? "", r.employee.designation?.title ?? "", r.reviewer ? fullName(r.reviewer) : "",
      humanize(r.status), r.selfRating, r.managerRating, r.finalRating,
      ...comps.flatMap((c) => [c.self, c.manager]),
      r.achievements, r.selfComments, r.managerComments, r.improvementAreas,
      r.submittedAt ? fmtDateTime(r.submittedAt, tz) : "", r.completedAt ? fmtDateTime(r.completedAt, tz) : "",
    ];
  });
  return csvResponse(`review-cycle-${slugify(cycle.name) || "export"}-${ymd(cycle.periodEnd)}.csv`, toCsv(headers, rows));
}
