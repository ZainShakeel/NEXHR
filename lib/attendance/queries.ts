/** Read models shared by the attendance pages and their CSV exports. */
import { db } from "@/lib/db";
import { getDayMatrix, summarize, type DayCode, type DayInfo, type DaySummary } from "@/lib/calendar";
import { monthRange } from "@/lib/dates";
import { fullName } from "@/lib/format";

export interface DailyRow {
  id: string;
  name: string;
  code: string;
  department: string | null;
  branch: string | null;
  shift: string | null;
  day: DayInfo;
}

/** Every employee employed on `date` with their resolved day (one matrix call). */
export async function loadDaily(companyId: string, date: Date, filter: { departmentId?: string; branchId?: string; status?: string }): Promise<DailyRow[]> {
  const matrix = await getDayMatrix(companyId, { from: date, to: date });
  const ids = [...matrix.keys()];
  if (!ids.length) return [];
  const employees = await db.employee.findMany({
    where: { companyId, id: { in: ids }, ...(filter.departmentId ? { departmentId: filter.departmentId } : {}), ...(filter.branchId ? { branchId: filter.branchId } : {}) },
    select: { id: true, firstName: true, lastName: true, code: true, department: { select: { name: true } }, branch: { select: { name: true } }, shift: { select: { name: true } } },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  const rows: DailyRow[] = [];
  for (const e of employees) {
    const day = matrix.get(e.id)?.[0];
    if (!day || !day.employed) continue;
    if (filter.status && day.code !== filter.status) continue;
    rows.push({ id: e.id, name: fullName(e), code: e.code, department: e.department?.name ?? null, branch: e.branch?.name ?? null, shift: e.shift?.name ?? null, day });
  }
  return rows;
}

export interface SheetRow {
  id: string;
  name: string;
  code: string;
  department: string | null;
  days: DayInfo[];
  summary: DaySummary;
}

/**
 * Employees × days for a month. `onlyIds` restricts to a manager's reporting line (pass undefined for the whole company).
 * One getDayMatrix call regardless of headcount.
 */
export async function loadSheet(companyId: string, year: number, month: number, opts: { departmentId?: string; onlyIds?: string[] }): Promise<SheetRow[]> {
  const { start, end } = monthRange(year, month);
  const employees = await db.employee.findMany({
    where: {
      companyId, joinDate: { lte: end }, OR: [{ exitDate: null }, { exitDate: { gte: start } }],
      ...(opts.departmentId ? { departmentId: opts.departmentId } : {}),
      ...(opts.onlyIds ? { id: { in: opts.onlyIds } } : {}),
    },
    select: { id: true, firstName: true, lastName: true, code: true, department: { select: { name: true } } },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  if (!employees.length) return [];
  const matrix = await getDayMatrix(companyId, { from: start, to: end, employeeIds: employees.map((e) => e.id) });
  return employees.map((e) => {
    const days = matrix.get(e.id) ?? [];
    return { id: e.id, name: fullName(e), code: e.code, department: e.department?.name ?? null, days, summary: summarize(days) };
  });
}

export const DAY_CODES: DayCode[] = ["P", "L", "HD", "A", "LV", "UL", "H", "W"];
