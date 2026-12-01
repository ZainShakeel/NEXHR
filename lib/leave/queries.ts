/** Query builders shared by the leave pages and their CSV exports. */
import type { Prisma, RequestStatus } from "@prisma/client";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { getTeamIds, isAdmin } from "@/lib/permissions";
import { parseDate } from "@/lib/dates";
import { ACTIVE_STATUSES } from "./balances";

export type SearchParams = Record<string, string | undefined>;
export const PAGE_SIZE = 25;
export const REQUEST_STATUSES: RequestStatus[] = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"];

export const pageOf = (sp: SearchParams) => Math.max(1, Math.floor(Number(sp.page)) || 1);

/** `q` matches first name, last name, "first last" or employee code. */
export function employeeSearch(q: string | undefined): Prisma.EmployeeWhereInput {
  const term = q?.trim();
  if (!term) return {};
  const parts = term.split(/\s+/).slice(0, 3);
  return {
    AND: parts.map((p) => ({
      OR: [
        { firstName: { contains: p, mode: "insensitive" as const } },
        { lastName: { contains: p, mode: "insensitive" as const } },
        { code: { contains: p, mode: "insensitive" as const } },
      ],
    })),
  };
}

/** Admin "All requests" filter: status / type / department / date range (overlap) / employee search. */
export function requestWhere(companyId: string, sp: SearchParams): Prisma.LeaveRequestWhereInput {
  const where: Prisma.LeaveRequestWhereInput = { companyId };
  if (sp.status && (REQUEST_STATUSES as string[]).includes(sp.status)) where.status = sp.status as RequestStatus;
  if (sp.type) where.leaveTypeId = sp.type;
  const from = parseDate(sp.from);
  const to = parseDate(sp.to);
  if (from) where.endDate = { gte: from };
  if (to) where.startDate = { lte: to };
  const emp: Prisma.EmployeeWhereInput = { ...employeeSearch(sp.q) };
  if (sp.dept) emp.departmentId = sp.dept;
  if (Object.keys(emp).length) where.employee = emp;
  return where;
}

/** Admin "Balances" filter: people who currently hold balances, by department / search. */
export function balanceEmployeeWhere(companyId: string, sp: SearchParams): Prisma.EmployeeWhereInput {
  return { companyId, status: { in: ACTIVE_STATUSES }, ...(sp.dept ? { departmentId: sp.dept } : {}), ...employeeSearch(sp.q) };
}

/** Query-string of the given params (empty values dropped). */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  return q.toString();
}

/**
 * Whose leave a user may see on the shared calendar / "who is off":
 * admins everyone (null = no restriction); others themselves, their reporting line,
 * colleagues in their department and people reporting to the same manager.
 */
export async function calendarScope(s: Session): Promise<{ all: boolean; ids: string[]; teamIds: string[] }> {
  if (isAdmin(s)) return { all: true, ids: [], teamIds: [] };
  if (!s.employeeId) return { all: false, ids: [], teamIds: [] };
  const [me, teamIds] = await Promise.all([
    db.employee.findFirst({ where: { id: s.employeeId, companyId: s.companyId }, select: { departmentId: true, managerId: true } }),
    getTeamIds(s),
  ]);
  const or: Prisma.EmployeeWhereInput[] = [];
  if (me?.departmentId) or.push({ departmentId: me.departmentId });
  if (me?.managerId) or.push({ managerId: me.managerId }, { id: me.managerId });
  const peers = or.length ? await db.employee.findMany({ where: { companyId: s.companyId, OR: or }, select: { id: true } }) : [];
  return { all: false, ids: [...new Set([s.employeeId, ...teamIds, ...peers.map((p) => p.id)])], teamIds };
}

/** What every /leave tab needs to know about the viewer. */
export interface LeaveCtx {
  s: Session;
  sp: SearchParams;
  admin: boolean;
  /** CompanySettings.leaveYearStartMonth */
  startMonth: number;
  /** Current leave year */
  year: number;
  /** Today in the company timezone (date-only) */
  today: Date;
}
