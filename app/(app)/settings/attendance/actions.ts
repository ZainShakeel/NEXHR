"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, bool, numOf, optNum, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit } from "@/lib/notify";
import { dateOnly, fmtDate, parseDate, ymd } from "@/lib/dates";

const PATH = "/settings/attendance";
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
function intIn(fd: FormData, key: string, label: string, min: number, max: number, fallback?: number): number {
  const v = Math.round(numOf(fd, key, fallback ?? min));
  if (v < min || v > max) throw new UserError(`${label} must be between ${min} and ${max}.`);
  return v;
}

// ── Shifts ──

export async function saveShift(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const name = reqStr(fd, "name", "Shift name");
    const startTime = str(fd, "startTime"), endTime = str(fd, "endTime");
    if (!HHMM.test(startTime) || !HHMM.test(endTime)) throw new UserError("Enter the start and end time.");
    if (startTime === endTime) throw new UserError("Start and end time cannot be the same.");
    const breakMinutes = intIn(fd, "breakMinutes", "Break", 0, 240, 60);
    const graceRaw = optNum(fd, "graceMinutes");
    const graceMinutes = graceRaw == null ? null : Math.round(graceRaw);
    if (graceMinutes != null && (graceMinutes < 0 || graceMinutes > 180)) throw new UserError("Grace must be between 0 and 180 minutes.");
    const isDefault = bool(fd, "isDefault");
    const isActive = id ? bool(fd, "isActive") : true;
    if (isDefault && !isActive) throw new UserError("The default shift must be active.");
    // A shift that ends at or before its start time runs past midnight.
    const isNight = bool(fd, "isNight") || endTime < startTime;
    const data = { name, startTime, endTime, breakMinutes, graceMinutes, isNight, isDefault, isActive };

    const clash = await db.shift.findFirst({ where: { companyId: s.companyId, name: { equals: name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
    if (clash) throw new UserError(`A shift named "${name}" already exists.`);

    let savedId = id;
    await db.$transaction(async (tx) => {
      if (id) {
        const existing = await tx.shift.findFirst({ where: { id, companyId: s.companyId } });
        if (!existing) throw new UserError("Shift not found.");
        await tx.shift.update({ where: { id }, data });
      } else savedId = (await tx.shift.create({ data: { companyId: s.companyId, ...data } })).id;
      if (isDefault) await tx.shift.updateMany({ where: { companyId: s.companyId, id: { not: savedId }, isDefault: true }, data: { isDefault: false } });
    });
    await audit(s, id ? "UPDATE" : "CREATE", "Shift", savedId, `${id ? "Updated" : "Created"} shift ${name} (${startTime} – ${endTime})${isDefault ? ", set as default" : ""}`);
    revalidatePath(PATH);
    revalidatePath("/attendance");
    return "Shift saved";
  });
}

export async function deleteShift(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const shift = await db.shift.findFirst({ where: { id, companyId: s.companyId }, include: { _count: { select: { employees: true } } } });
    if (!shift) throw new UserError("Shift not found.");
    if (shift._count.employees > 0) throw new UserError(`${shift._count.employees} employee${shift._count.employees === 1 ? " is" : "s are"} on this shift. Move them to another shift first, or mark the shift inactive.`);
    await db.shift.delete({ where: { id: shift.id } });
    await audit(s, "DELETE", "Shift", shift.id, `Deleted shift ${shift.name}`);
    revalidatePath(PATH);
    return "Shift deleted";
  });
}

/** Bulk assignment: picked employees win; otherwise everyone in the chosen department (or the whole company). */
export async function assignShift(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const shiftId = str(fd, "shiftId");
    let shiftName = "the company default shift";
    if (shiftId) {
      const shift = await db.shift.findFirst({ where: { id: shiftId, companyId: s.companyId } });
      if (!shift) throw new UserError("Shift not found.");
      if (!shift.isActive) throw new UserError("This shift is inactive. Activate it before assigning people to it.");
      shiftName = shift.name;
    }
    const picked = fd.getAll("employeeIds").filter((v): v is string => typeof v === "string" && v !== "");
    const dept = str(fd, "departmentId");
    const active = { companyId: s.companyId, status: { in: ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] as ("PROBATION" | "ACTIVE" | "NOTICE_PERIOD")[] } };
    let where;
    let target: string;
    if (picked.length) { where = { ...active, id: { in: picked } }; target = "selected employees"; }
    else if (dept === "ALL") { where = active; target = "all employees"; }
    else if (dept) {
      const d = await db.department.findFirst({ where: { id: dept, companyId: s.companyId }, select: { name: true } });
      if (!d) throw new UserError("Department not found.");
      where = { ...active, departmentId: dept };
      target = `the ${d.name} department`;
    } else throw new UserError("Choose a department or tick the employees to assign.");

    const r = await db.employee.updateMany({ where, data: { shiftId: shiftId || null } });
    if (!r.count) throw new UserError("No active employees matched your selection.");
    await audit(s, "UPDATE", "Shift", shiftId || null, `Assigned ${shiftName} to ${r.count} employee${r.count === 1 ? "" : "s"} (${target})`);
    revalidatePath(PATH);
    revalidatePath("/attendance");
    return `${r.count} employee${r.count === 1 ? "" : "s"} moved to ${shiftName}`;
  });
}

// ── Holidays ──

export async function saveHoliday(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const name = reqStr(fd, "name", "Holiday name");
    const date = parseDate(fd.get("date"));
    if (!date) throw new UserError("Date is required.");
    const branchId = str(fd, "branchId") || null;
    if (branchId && !(await db.branch.count({ where: { id: branchId, companyId: s.companyId } }))) throw new UserError("Branch not found.");
    const dup = await db.holiday.findFirst({ where: { companyId: s.companyId, date, branchId, ...(id ? { id: { not: id } } : {}) }, select: { name: true } });
    if (dup) throw new UserError(`"${dup.name}" is already a holiday on ${fmtDate(date)}${branchId ? " for this branch" : ""}.`);
    const data = { name, date, branchId, isOptional: bool(fd, "isOptional") };
    let savedId = id;
    if (id) {
      const existing = await db.holiday.findFirst({ where: { id, companyId: s.companyId } });
      if (!existing) throw new UserError("Holiday not found.");
      await db.holiday.update({ where: { id }, data });
    } else savedId = (await db.holiday.create({ data: { companyId: s.companyId, ...data } })).id;
    await audit(s, id ? "UPDATE" : "CREATE", "Holiday", savedId, `${id ? "Updated" : "Added"} holiday ${name} on ${fmtDate(date)}`);
    revalidatePath(PATH);
    revalidatePath("/attendance");
    return "Holiday saved";
  });
}

export async function deleteHoliday(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const h = await db.holiday.findFirst({ where: { id, companyId: s.companyId } });
    if (!h) throw new UserError("Holiday not found.");
    await db.holiday.delete({ where: { id: h.id } });
    await audit(s, "DELETE", "Holiday", h.id, `Deleted holiday ${h.name} on ${fmtDate(h.date)}`);
    revalidatePath(PATH);
    revalidatePath("/attendance");
    return "Holiday deleted";
  });
}

const PK_HOLIDAYS: { name: string; month: number; day: number }[] = [
  { name: "Kashmir Day", month: 2, day: 5 },
  { name: "Pakistan Day", month: 3, day: 23 },
  { name: "Labour Day", month: 5, day: 1 },
  { name: "Independence Day", month: 8, day: 14 },
  { name: "Iqbal Day", month: 11, day: 9 },
  { name: "Quaid-e-Azam Day", month: 12, day: 25 },
];

/** Inserts the fixed-date national holidays for a year (all branches), skipping dates that already have one. */
export async function addPakistanHolidays(year: number): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new UserError("Choose a valid year.");
    const existing = await db.holiday.findMany({ where: { companyId: s.companyId, branchId: null, date: { gte: dateOnly(year, 1, 1), lte: dateOnly(year, 12, 31) } }, select: { date: true } });
    const taken = new Set(existing.map((h) => ymd(h.date)));
    const add = PK_HOLIDAYS.map((h) => ({ name: h.name, date: dateOnly(year, h.month, h.day) })).filter((h) => !taken.has(ymd(h.date)));
    if (!add.length) return `All national holidays for ${year} are already in the list`;
    await db.holiday.createMany({ data: add.map((h) => ({ companyId: s.companyId, name: h.name, date: h.date })) });
    await audit(s, "CREATE", "Holiday", null, `Added ${add.length} Pakistan public holidays for ${year}`);
    revalidatePath(PATH);
    revalidatePath("/attendance");
    return `Added ${add.length} holiday${add.length === 1 ? "" : "s"} for ${year}`;
  });
}

// ── Policy ──

export async function savePolicy(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const weekendDays = [...new Set(fd.getAll("weekendDays").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
    if (weekendDays.length > 6) throw new UserError("At least one day of the week must be a working day.");
    const workingHoursPerDay = numOf(fd, "workingHoursPerDay", 8);
    if (workingHoursPerDay < 1 || workingHoursPerDay > 24) throw new UserError("Working hours per day must be between 1 and 24.");
    const data = {
      weekendDays,
      workingHoursPerDay,
      lateGraceMinutes: intIn(fd, "lateGraceMinutes", "Late grace", 0, 180, 15),
      halfDayBelowMinutes: intIn(fd, "halfDayBelowMinutes", "Half-day threshold", 0, 720, 240),
      overtimeMinMinutes: intIn(fd, "overtimeMinMinutes", "Minimum overtime", 0, 480, 30),
      geofenceRequired: bool(fd, "geofenceRequired"),
      allowRemoteCheckIn: bool(fd, "allowRemoteCheckIn"),
      autoCheckoutEnabled: bool(fd, "autoCheckoutEnabled"),
      overtimeEnabled: bool(fd, "overtimeEnabled"),
    };
    await db.companySettings.upsert({ where: { companyId: s.companyId }, update: data, create: { companyId: s.companyId, ...data } });
    await audit(s, "UPDATE", "CompanySettings", null, "Updated attendance policy");
    revalidatePath(PATH);
    revalidatePath("/attendance");
    revalidatePath("/dashboard");
    return "Attendance policy saved";
  });
}
