/** Server-side recruitment helpers: access scope, activity log, small formatters. */
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireSession, type Session } from "@/lib/session";
import { isAdmin, isManager } from "@/lib/permissions";
import { UserError } from "@/lib/action";
import { money } from "@/lib/format";

export * from "./constants";

/** Jobs the session may see: admins the whole company, everyone else only jobs they are the hiring manager of. */
export function jobScope(s: Session): Prisma.JobOpeningWhereInput {
  return isAdmin(s) ? { companyId: s.companyId } : { companyId: s.companyId, hiringManagerId: s.employeeId ?? "__none__" };
}
/** Candidates the session may see (through the job scope). */
export function candidateScope(s: Session): Prisma.CandidateWhereInput {
  return isAdmin(s) ? { companyId: s.companyId } : { companyId: s.companyId, job: { hiringManagerId: s.employeeId ?? "__none__" } };
}

/**
 * Page guard for /recruitment: admins, managers, hiring managers and interviewers.
 * Everyone else goes back to the dashboard.
 */
export async function requireRecruiter(): Promise<Session> {
  const s = await requireSession();
  if (isAdmin(s)) return s;
  if (!s.employeeId) redirect("/dashboard");
  if (s.role === "MANAGER" || (await isManager(s))) return s;
  const [jobs, interviews] = await Promise.all([
    db.jobOpening.count({ where: { companyId: s.companyId, hiringManagerId: s.employeeId } }),
    db.interview.count({ where: { interviewerId: s.employeeId, candidate: { companyId: s.companyId } } }),
  ]);
  if (jobs + interviews === 0) redirect("/dashboard");
  return s;
}

/** Action guard: the candidate must belong to the company and be within the session's job scope. */
export async function assertCandidate(s: Session, candidateId: string) {
  const c = await db.candidate.findFirst({ where: { id: candidateId, ...candidateScope(s) }, include: { job: true } });
  if (!c) throw new UserError("Candidate not found.");
  return c;
}

export async function logActivity(candidateId: string, text: string, byName?: string | null) {
  await db.candidateActivity.create({ data: { candidateId, text, byName: byName ?? null } });
}

export function salaryRange(min: number | null, max: number | null, currency: string): string | null {
  if (min && max) return `${money(min, currency)} – ${money(max, currency)}`;
  if (min) return `From ${money(min, currency)}`;
  if (max) return `Up to ${money(max, currency)}`;
  return null;
}

export function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1) return { firstName: parts[0] ?? "", lastName: "" };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1]! };
}

/** Select options for job / hire forms (all scoped to the company). */
export async function loadJobOptions(companyId: string) {
  const [departments, designations, branches, employees] = await Promise.all([
    db.department.findMany({ where: { companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.designation.findMany({ where: { companyId }, orderBy: { title: "asc" }, select: { id: true, title: true } }),
    db.branch.findMany({ where: { companyId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, city: true } }),
    db.employee.findMany({
      where: { companyId, status: { in: ["ACTIVE", "PROBATION", "NOTICE_PERIOD"] } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: { id: true, firstName: true, lastName: true, code: true },
    }),
  ]);
  return {
    departments: departments.map((d) => ({ id: d.id, label: d.name })),
    designations: designations.map((d) => ({ id: d.id, label: d.title })),
    branches: branches.map((b) => ({ id: b.id, label: b.city && b.city !== b.name ? `${b.name} (${b.city})` : b.name })),
    employees: employees.map((e) => ({ id: e.id, label: `${e.firstName} ${e.lastName}`.trim() + ` · ${e.code}` })),
  };
}
