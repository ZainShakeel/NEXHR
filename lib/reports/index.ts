/** Report registry and the shared filter / scope resolution used by the report pages and their CSV exports. */
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { getTeamIds, isAdmin } from "@/lib/permissions";
import { dateOnly, monthRange, parseDate, today, ymd } from "@/lib/dates";
import type { ReportCtx, ReportDef, ReportResult } from "./types";
import { headcountReport, turnoverReport } from "./people";
import { attendanceReport, lateAbsenceReport, leaveReport } from "./time";
import { expensesReport, loansReport, payrollReport, salaryRegisterReport } from "./pay";
import { assetsReport, recruitmentReport } from "./other";

export const REPORTS: ReportDef[] = [
  { slug: "headcount", group: "People", title: "Headcount & demographics", description: "Active employees by department, branch, designation, employment type, gender, age and tenure.", filters: ["department", "branch"], run: headcountReport },
  { slug: "turnover", group: "People", title: "Joiners, leavers & turnover", description: "Hires, exits and the attrition rate for any period, with the people behind the numbers.", filters: ["range", "department", "branch"], run: turnoverReport },
  { slug: "recruitment", group: "People", title: "Recruitment funnel", description: "Candidates per stage for each job opening, sources and time to hire.", filters: ["range", "department", "branch"], run: recruitmentReport },
  { slug: "attendance", group: "Time", title: "Attendance summary", description: "Per-employee monthly totals: working days, present, late, absent, leave, hours and overtime.", filters: ["month", "department", "branch"], run: attendanceReport },
  { slug: "late-absence", group: "Time", title: "Late arrivals & absenteeism", description: "Who came late or was absent most often in a month.", filters: ["month", "department", "branch"], run: lateAbsenceReport },
  { slug: "leave", group: "Time", title: "Leave report", description: "Leave taken by type and employee, plus the balances snapshot for the leave year.", filters: ["range", "department", "branch"], defaultRange: "year", run: leaveReport },
  { slug: "payroll", group: "Pay", title: "Payroll summary", description: "Gross, deductions, tax, net pay and employer cost by month and by department.", adminOnly: true, filters: ["year", "monthOfYear"], run: payrollReport },
  { slug: "salary-register", group: "Pay", title: "Salary & tax register", description: "Fiscal-year-to-date gross pay, income tax deducted and EOBI for every employee.", adminOnly: true, filters: ["fy", "department", "branch"], run: salaryRegisterReport },
  { slug: "loans", group: "Pay", title: "Loans outstanding", description: "Active loans and advances with the amount recovered and the balance left.", adminOnly: true, filters: ["department", "branch"], run: loansReport },
  { slug: "expenses", group: "Pay", title: "Expense claims", description: "Claims by category and status for a period.", filters: ["range", "department", "branch"], run: expensesReport },
  { slug: "assets", group: "Workplace", title: "Asset register", description: "Company assets by category, status and assignee.", adminOnly: true, filters: [], run: assetsReport },
];

export interface ReportAccess { admin: boolean; scopeIds: string[] | null }
/** Admins see the whole company, managers their reporting line; everybody else gets null (no access). */
export async function reportAccess(s: Session): Promise<ReportAccess | null> {
  if (isAdmin(s)) return { admin: true, scopeIds: null };
  const team = await getTeamIds(s);
  if (s.role !== "MANAGER" && team.length === 0) return null;
  return { admin: false, scopeIds: team };
}
export const reportsFor = (a: ReportAccess) => REPORTS.filter((r) => a.admin || !r.adminOnly);

export interface ReportOptions { departments: { id: string; name: string }[]; branches: { id: string; name: string }[]; years: number[] }
export interface LoadedReport { def: ReportDef; ctx: ReportCtx; options: ReportOptions; result: ReportResult; /** Normalised filter values, ready for form defaults and export links */ values: Record<string, string> }

type SP = Record<string, string | undefined>;
const intIn = (v: string | undefined, min: number, max: number) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };

/** Resolves access, filters and data for one report. Returns null when the report does not exist or the user may not see it. */
export async function loadReport(s: Session, slug: string, sp: SP): Promise<LoadedReport | null> {
  const def = REPORTS.find((r) => r.slug === slug);
  if (!def) return null;
  const access = await reportAccess(s);
  if (!access || (def.adminOnly && !access.admin)) return null;

  const [settings, departments, branches] = await Promise.all([
    db.companySettings.findUnique({ where: { companyId: s.companyId }, select: { fiscalYearStartMonth: true, leaveYearStartMonth: true } }),
    def.filters.includes("department") ? db.department.findMany({ where: { companyId: s.companyId }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    def.filters.includes("branch") ? db.branch.findMany({ where: { companyId: s.companyId }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
  ]);
  const tz = s.company.timezone;
  const now = today(tz);
  const cy = now.getUTCFullYear(), cm = now.getUTCMonth() + 1;
  const fiscalStartMonth = settings?.fiscalYearStartMonth ?? 7;

  let from = parseDate(sp.from) ?? dateOnly(cy, 1, 1);
  let to = parseDate(sp.to) ?? (def.defaultRange === "year" ? dateOnly(cy, 12, 31) : now);
  if (from > to) [from, to] = [to, from];
  const mm = /^(\d{4})-(\d{2})$/.exec(sp.month ?? "");
  const month = mm ? intIn(mm[2], 1, 12) ?? cm : cm;
  const year = mm ? intIn(mm[1], 2000, 2100) ?? cy : intIn(sp.year, 2000, 2100) ?? cy;
  const fy = intIn(sp.fy, 2000, 2100) ?? (cm >= fiscalStartMonth ? cy : cy - 1);
  const monthOfYear = intIn(sp.m, 1, 12);
  // Ids from the URL are only used when they belong to this company.
  const departmentId = departments.some((d) => d.id === sp.department) ? sp.department! : null;
  const branchId = branches.some((b) => b.id === sp.branch) ? sp.branch! : null;

  const ctx: ReportCtx = {
    s, companyId: s.companyId, currency: s.company.currency, tz, today: now, scopeIds: access.scopeIds,
    from, to, month, year, monthOfYear, fy, fiscalStartMonth, leaveYearStartMonth: settings?.leaveYearStartMonth ?? 1, departmentId, branchId,
  };
  const values: Record<string, string> = {};
  for (const f of def.filters) {
    if (f === "range") { values.from = ymd(from); values.to = ymd(to); }
    if (f === "month") values.month = ymd(monthRange(year, month).start).slice(0, 7);
    if (f === "year") values.year = String(year);
    if (f === "monthOfYear" && monthOfYear) values.m = String(monthOfYear);
    if (f === "fy") values.fy = String(fy);
    if (f === "department" && departmentId) values.department = departmentId;
    if (f === "branch" && branchId) values.branch = branchId;
  }
  const years = Array.from({ length: 6 }, (_, i) => cy - i);
  return { def, ctx, options: { departments, branches, years }, result: await def.run(ctx), values };
}
