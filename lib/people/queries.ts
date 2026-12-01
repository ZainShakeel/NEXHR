/** Server-only query helpers for the People module. */
import type { EmployeeStatus, EmploymentType, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { canManage, isAdmin } from "@/lib/permissions";
import type { Session } from "@/lib/session";
import { fullName } from "@/lib/format";
import { EMPLOYEE_STATUSES, EMPLOYMENT_TYPES, EXITED_STATUSES, WORKING_STATUSES, type OrgOptions } from "./constants";

/** Dropdown options for departments, designations, branches, shifts and possible managers of one company. */
export async function loadOrgOptions(companyId: string): Promise<OrgOptions> {
  const [departments, designations, branches, shifts, managers] = await Promise.all([
    db.department.findMany({ where: { companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.designation.findMany({ where: { companyId }, orderBy: { title: "asc" }, select: { id: true, title: true } }),
    db.branch.findMany({ where: { companyId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.shift.findMany({ where: { companyId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, startTime: true, endTime: true } }),
    db.employee.findMany({
      where: { companyId, status: { in: [...WORKING_STATUSES] } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: { id: true, firstName: true, lastName: true, code: true },
    }),
  ]);
  return {
    departments: departments.map((d) => ({ id: d.id, label: d.name })),
    designations: designations.map((d) => ({ id: d.id, label: d.title })),
    branches: branches.map((b) => ({ id: b.id, label: b.name })),
    shifts: shifts.map((x) => ({ id: x.id, label: `${x.name} (${x.startTime} - ${x.endTime})` })),
    managers: managers.map((m) => ({ id: m.id, label: `${fullName(m)} (${m.code})` })),
  };
}

export interface DirectoryFilters { q?: string; department?: string; branch?: string; status?: string; type?: string }

/**
 * Prisma filter for the employee directory. Exited employees are hidden unless a status is chosen ("ALL" shows everyone).
 * `scopeIds` limits the result to those employees (a manager's reporting line).
 */
export function directoryWhere(companyId: string, f: DirectoryFilters, scopeIds?: string[]): Prisma.EmployeeWhereInput {
  const and: Prisma.EmployeeWhereInput[] = [];
  for (const word of (f.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
    and.push({ OR: [
      { firstName: { contains: word, mode: "insensitive" } }, { lastName: { contains: word, mode: "insensitive" } },
      { code: { contains: word, mode: "insensitive" } }, { email: { contains: word, mode: "insensitive" } },
    ] });
  }
  const status = (EMPLOYEE_STATUSES as readonly string[]).includes(f.status ?? "") ? (f.status as EmployeeStatus) : null;
  const type = (EMPLOYMENT_TYPES as readonly string[]).includes(f.type ?? "") ? (f.type as EmploymentType) : null;
  return {
    companyId,
    ...(scopeIds ? { id: { in: scopeIds } } : {}),
    ...(f.department ? { departmentId: f.department } : {}),
    ...(f.branch ? { branchId: f.branch } : {}),
    ...(type ? { employmentType: type } : {}),
    ...(status ? { status } : f.status === "ALL" ? {} : { status: { notIn: [...EXITED_STATUSES] } }),
    ...(and.length ? { AND: and } : {}),
  };
}

/** admin = HR/owner · self = own profile · manager = someone in the viewer's reporting line · public = a colleague */
export type ProfileAccess = "admin" | "self" | "manager" | "public";
/** What the session may see of an employee (the employee must already be known to belong to the company). */
export async function profileAccess(s: Session, employeeId: string): Promise<ProfileAccess> {
  if (isAdmin(s)) return "admin";
  if (s.employeeId === employeeId) return "self";
  return (await canManage(s, employeeId)) ? "manager" : "public";
}

/** "2 yrs 3 mos" between two date-only values. */
export function tenure(from: Date, to: Date): string {
  if (to < from) return "Not started yet";
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();
  if (to.getUTCDate() < from.getUTCDate()) months--;
  const y = Math.floor(months / 12), m = months % 12;
  if (y === 0 && m === 0) return "Less than a month";
  return [y ? `${y} yr${y > 1 ? "s" : ""}` : "", m ? `${m} mo${m > 1 ? "s" : ""}` : ""].filter(Boolean).join(" ");
}
