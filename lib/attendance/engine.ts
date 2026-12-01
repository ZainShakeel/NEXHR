/**
 * Attendance engine — every path that writes an Attendance row (web punch, manual entry, regularisation
 * approval, auto check-out) goes through `recomputeAttendance` so late / worked / overtime / status always agree.
 *
 * Row semantics (see prisma/schema.prisma): one row per employee per company-local day. Only PRESENT / LATE /
 * HALF_DAY / ABSENT are ever written — weekends, holidays and leave are derived by lib/calendar.ts.
 */
import type { Attendance, AttendanceStatus, CompanySettings, Shift } from "@prisma/client";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { UserError } from "@/lib/action";
import { addDays, dow, fmtDate, fmtMinutes, fmtTime, today, ymd, zonedTime } from "@/lib/dates";

// ── Shift & policy ──

export type ShiftLike = Pick<Shift, "name" | "startTime" | "endTime" | "breakMinutes" | "graceMinutes" | "isNight"> & { id: string | null };
export const FALLBACK_SHIFT: ShiftLike = { id: null, name: "General", startTime: "09:00", endTime: "18:00", breakMinutes: 60, graceMinutes: null, isNight: false };

export type Policy = Pick<CompanySettings,
  "weekendDays" | "workingHoursPerDay" | "lateGraceMinutes" | "halfDayBelowMinutes" | "geofenceRequired" | "allowRemoteCheckIn" | "autoCheckoutEnabled" | "overtimeEnabled" | "overtimeMinMinutes">;
export const DEFAULT_POLICY: Policy = {
  weekendDays: [0, 6], workingHoursPerDay: 8, lateGraceMinutes: 15, halfDayBelowMinutes: 240, geofenceRequired: false,
  allowRemoteCheckIn: true, autoCheckoutEnabled: true, overtimeEnabled: true, overtimeMinMinutes: 30,
};

export async function getPolicy(companyId: string): Promise<Policy> {
  return (await db.companySettings.findUnique({ where: { companyId } })) ?? DEFAULT_POLICY;
}
/** The company default shift, or 09:00–18:00 when none is configured. */
export async function getDefaultShift(companyId: string): Promise<ShiftLike> {
  const s = await db.shift.findFirst({ where: { companyId, isDefault: true, isActive: true } });
  return s ?? FALLBACK_SHIFT;
}
/** The shift that applies to an employee: their own, else the company default, else 09:00–18:00. */
export const resolveShift = (own: Shift | null | undefined, fallback: ShiftLike): ShiftLike => own ?? fallback;

/** True when the shift runs past midnight (flagged as night, or its end time is not after its start time). */
export const crossesMidnight = (shift: Pick<Shift, "startTime" | "endTime">) => shift.endTime <= shift.startTime;
export const isNightShift = (shift: Pick<Shift, "startTime" | "endTime" | "isNight">) => shift.isNight || crossesMidnight(shift);

/** Start / end instants of the shift that begins on `day` (end rolls into the next day for night shifts). */
export function shiftWindow(day: Date, shift: Pick<Shift, "startTime" | "endTime">, tz: string): { start: Date; end: Date } {
  const start = zonedTime(day, shift.startTime, tz);
  const end = zonedTime(crossesMidnight(shift) ? addDays(day, 1) : day, shift.endTime, tz);
  return { start, end };
}
export const shiftLabel = (shift: ShiftLike) => `${shift.name} · ${shift.startTime} – ${shift.endTime}`;

/**
 * Builds check-in / check-out instants from "HH:mm" inputs for the shift day `day`.
 * A check-out time that is not after the check-in time is taken to be on the following day (night shifts).
 */
export function buildPunchTimes(day: Date, inTime: string | null, outTime: string | null, tz: string): { checkIn: Date | null; checkOut: Date | null } {
  const ok = (t: string | null): t is string => !!t && /^\d{2}:\d{2}$/.test(t);
  const checkIn = ok(inTime) ? zonedTime(day, inTime, tz) : null;
  let checkOut = ok(outTime) ? zonedTime(day, outTime, tz) : null;
  if (checkIn && checkOut && checkOut <= checkIn) checkOut = zonedTime(addDays(day, 1), outTime!, tz);
  return { checkIn, checkOut };
}

// ── Off days (weekend / holiday) ──

/** Returns a resolver telling whether `day` is a weekend or holiday for an employee of the given branch. */
export async function offDayResolver(companyId: string, from: Date, to: Date, policy?: Policy): Promise<(day: Date, branchId: string | null) => boolean> {
  const [p, holidays] = await Promise.all([
    policy ? Promise.resolve(policy) : getPolicy(companyId),
    db.holiday.findMany({ where: { companyId, date: { gte: from, lte: to } }, select: { date: true, branchId: true } }),
  ]);
  const weekend = new Set(p.weekendDays);
  return (day, branchId) => weekend.has(dow(day)) || holidays.some((h) => ymd(h.date) === ymd(day) && (!h.branchId || h.branchId === branchId));
}

// ── Geofence ──

/** Great-circle distance in metres. */
export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000, rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
const fmtDistance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
const validCoord = (lat?: number | null, lng?: number | null): lat is number =>
  typeof lat === "number" && typeof lng === "number" && isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

// ── The one place where the numbers are derived ──

export interface Computed {
  status: AttendanceStatus;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  workedMinutes: number;
  overtimeMinutes: number;
}
const minutesBetween = (a: Date, b: Date) => Math.max(0, Math.floor((b.getTime() - a.getTime()) / 60_000));

/**
 * Derives late / worked / early-leave / overtime / status from the punches of one shift day.
 * `isOffDay` (weekend or holiday): never late or early, and all worked time is overtime.
 */
export function recomputeAttendance(input: { day: Date; checkIn: Date; checkOut: Date | null; shift: ShiftLike; policy: Policy; tz: string; isOffDay: boolean }): Computed {
  const { day, checkIn, checkOut, shift, policy, tz, isOffDay } = input;
  const { start, end } = shiftWindow(day, shift, tz);
  const grace = shift.graceMinutes ?? policy.lateGraceMinutes;

  let lateMinutes = 0;
  if (!isOffDay && checkIn.getTime() > start.getTime() + grace * 60_000) lateMinutes = minutesBetween(start, checkIn);
  const late = lateMinutes > 0;

  if (!checkOut) return { status: late ? "LATE" : "PRESENT", lateMinutes, earlyLeaveMinutes: 0, workedMinutes: 0, overtimeMinutes: 0 };

  const elapsed = minutesBetween(checkIn, checkOut);
  const workedMinutes = elapsed > 300 ? Math.max(0, elapsed - shift.breakMinutes) : elapsed;
  const earlyLeaveMinutes = !isOffDay && checkOut < end ? minutesBetween(checkOut, end) : 0;

  let overtimeMinutes = 0;
  if (policy.overtimeEnabled) {
    if (isOffDay) overtimeMinutes = workedMinutes;
    else {
      const after = checkOut > end ? minutesBetween(checkIn > end ? checkIn : end, checkOut) : 0;
      overtimeMinutes = after >= policy.overtimeMinMinutes ? after : 0;
    }
  }
  const status: AttendanceStatus = isOffDay ? "PRESENT" : workedMinutes < policy.halfDayBelowMinutes ? "HALF_DAY" : late ? "LATE" : "PRESENT";
  return { status, lateMinutes, earlyLeaveMinutes, workedMinutes, overtimeMinutes };
}

// ── Web punch ──

const EMPLOYED = ["PROBATION", "ACTIVE", "NOTICE_PERIOD"];

async function loadPunchContext(companyId: string, employeeId: string, tz: string) {
  const [employee, policy, fallback] = await Promise.all([
    db.employee.findFirst({ where: { id: employeeId, companyId }, include: { shift: true, branch: true } }),
    getPolicy(companyId),
    getDefaultShift(companyId),
  ]);
  if (!employee) return null;
  const shift = resolveShift(employee.shift, fallback);
  const now = new Date();
  const t = today(tz), y = addDays(t, -1);
  const rows = await db.attendance.findMany({ where: { employeeId, date: { in: [y, t] } } });
  const rowToday = rows.find((r) => ymd(r.date) === ymd(t)) ?? null;
  const rowYesterday = rows.find((r) => ymd(r.date) === ymd(y)) ?? null;

  // Night shifts: after midnight the "current" shift day is still yesterday until that shift is over.
  let day = t, row = rowToday;
  if (crossesMidnight(shift) && !rowToday?.checkIn) {
    const yEnd = shiftWindow(y, shift, tz).end;
    const open = rowYesterday?.checkIn && !rowYesterday.checkOut;
    if (open && now.getTime() <= yEnd.getTime() + 6 * 3_600_000) { day = y; row = rowYesterday; }
    else if (!rowYesterday && now < yEnd) { day = y; row = null; }
  }
  return { employee, policy, shift, now, day, row };
}

export interface PunchState {
  employee: { id: string; workMode: string; branchName: string | null; hasGeofence: boolean };
  shift: ShiftLike;
  policy: Policy;
  /** The shift day the next punch belongs to */
  day: Date;
  row: Attendance | null;
  phase: "IN" | "OUT" | "DONE";
  isOffDay: boolean;
}

/** What the punch card should show for the signed-in employee (null when the account has no employee record). */
export async function getPunchState(s: Session): Promise<PunchState | null> {
  if (!s.employeeId) return null;
  const tz = s.company.timezone;
  const ctx = await loadPunchContext(s.companyId, s.employeeId, tz);
  if (!ctx) return null;
  const { employee, shift, policy, day, row } = ctx;
  const off = await offDayResolver(s.companyId, day, day, policy);
  return {
    employee: { id: employee.id, workMode: employee.workMode, branchName: employee.branch?.name ?? null, hasGeofence: employee.branch?.latitude != null && employee.branch?.longitude != null },
    shift, policy, day, row,
    phase: !row?.checkIn ? "IN" : !row.checkOut ? "OUT" : "DONE",
    isOffDay: off(day, employee.branchId),
  };
}

export async function checkIn(s: Session, input: { lat?: number | null; lng?: number | null; workMode?: string | null }): Promise<{ row: Attendance; message: string }> {
  if (!s.employeeId) throw new UserError("Your account is not linked to an employee profile.");
  const tz = s.company.timezone;
  const ctx = await loadPunchContext(s.companyId, s.employeeId, tz);
  if (!ctx) throw new UserError("Employee profile not found.");
  const { employee, policy, shift, now, day, row } = ctx;
  if (!EMPLOYED.includes(employee.status)) throw new UserError("Your employee profile is no longer active, so attendance cannot be recorded.");
  if (day < employee.joinDate) throw new UserError(`Your joining date is ${fmtDate(employee.joinDate)}. You can check in from that day.`);
  if (row?.checkIn) throw new UserError(row.checkOut ? "You have already checked in and out for this shift." : `You already checked in at ${fmtTime(row.checkIn, tz)}.`);

  // Work mode of this punch: on-site staff are always on-site; remote staff remote; hybrid staff choose (or we infer from the location).
  const branch = employee.branch;
  const hasFence = branch?.latitude != null && branch?.longitude != null;
  const hasLocation = validCoord(input.lat, input.lng);
  const distance = hasFence && hasLocation ? haversineMeters(input.lat!, input.lng!, branch!.latitude!, branch!.longitude!) : null;
  const inGeofence = distance == null ? null : distance <= branch!.radius;

  let workMode: string;
  if (employee.workMode === "REMOTE") workMode = "REMOTE";
  else if (employee.workMode === "HYBRID") workMode = input.workMode === "REMOTE" || input.workMode === "ONSITE" ? input.workMode : inGeofence === false ? "REMOTE" : "ONSITE";
  else workMode = "ONSITE";

  // A hybrid employee who is clearly away from the office is recorded as remote.
  if (employee.workMode === "HYBRID" && inGeofence === false) workMode = "REMOTE";

  if (policy.geofenceRequired && hasFence) {
    // Remote / hybrid staff may check in from anywhere only when the policy allows remote check-in.
    const mustBeOnSite = employee.workMode === "ONSITE" || !policy.allowRemoteCheckIn;
    if (mustBeOnSite) {
      if (!hasLocation) throw new UserError(`Location is required to check in at ${branch!.name}. Please allow location access in your browser and try again.`);
      if (!inGeofence) throw new UserError(`You are ${fmtDistance(distance!)} away from ${branch!.name}. Check-in is only allowed within ${branch!.radius} m of the office.`);
    }
  }

  const off = await offDayResolver(s.companyId, day, day, policy);
  const isOffDay = off(day, employee.branchId);
  const c = recomputeAttendance({ day, checkIn: now, checkOut: null, shift, policy, tz, isOffDay });
  const data = {
    checkIn: now, checkOut: null, ...c, overtimeApproved: false, source: "WEB", workMode,
    inLat: hasLocation ? input.lat! : null, inLng: hasLocation ? input.lng! : null, outLat: null, outLng: null, inGeofence,
  };
  let saved: Attendance;
  try {
    saved = row
      ? await db.attendance.update({ where: { id: row.id }, data })
      : await db.attendance.create({ data: { companyId: s.companyId, employeeId: employee.id, date: day, ...data } });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") throw new UserError("You have already checked in for this shift.");
    throw e;
  }
  const message = `Checked in at ${fmtTime(now, tz)}` + (c.lateMinutes ? ` — ${fmtMinutes(c.lateMinutes)} late` : isOffDay ? " — today is a day off, so this time counts as overtime" : "");
  return { row: saved, message };
}

export async function checkOut(s: Session, input: { lat?: number | null; lng?: number | null }): Promise<{ row: Attendance; message: string }> {
  if (!s.employeeId) throw new UserError("Your account is not linked to an employee profile.");
  const tz = s.company.timezone;
  const ctx = await loadPunchContext(s.companyId, s.employeeId, tz);
  if (!ctx) throw new UserError("Employee profile not found.");
  const { employee, policy, shift, now, day, row } = ctx;
  if (!row?.checkIn) throw new UserError("You have not checked in yet.");
  if (row.checkOut) throw new UserError(`You already checked out at ${fmtTime(row.checkOut, tz)}.`);

  const off = await offDayResolver(s.companyId, day, day, policy);
  const c = recomputeAttendance({ day, checkIn: row.checkIn, checkOut: now, shift, policy, tz, isOffDay: off(day, employee.branchId) });
  const hasLocation = validCoord(input.lat, input.lng);
  const saved = await db.attendance.update({
    where: { id: row.id },
    data: { checkOut: now, ...c, overtimeApproved: false, outLat: hasLocation ? input.lat! : null, outLng: hasLocation ? input.lng! : null },
  });
  const message = `Checked out at ${fmtTime(now, tz)} — worked ${fmtMinutes(c.workedMinutes)}` + (c.overtimeMinutes ? `, ${fmtMinutes(c.overtimeMinutes)} overtime` : "");
  return { row: saved, message };
}

// ── Manual entries / regularisation ──

export interface ManualInput {
  checkIn: Date | null;
  checkOut: Date | null;
  /** Explicit override: ABSENT (no times) or PRESENT / LATE / HALF_DAY on top of the computed numbers */
  status?: AttendanceStatus | null;
  note?: string | null;
  workMode?: string | null;
}

/**
 * Creates or replaces the attendance row of one employee for one day (admin edits, approved regularisations).
 * `source` is MANUAL or REGULARIZED. Pass `status: "ABSENT"` with no times for an explicit absent override.
 */
export async function upsertManualAttendance(companyId: string, employeeId: string, date: Date, input: ManualInput, source: "MANUAL" | "REGULARIZED" | "IMPORT" = "MANUAL"): Promise<Attendance> {
  const [employee, company, policy, fallback] = await Promise.all([
    db.employee.findFirst({ where: { id: employeeId, companyId }, include: { shift: true } }),
    db.company.findUnique({ where: { id: companyId }, select: { timezone: true } }),
    getPolicy(companyId),
    getDefaultShift(companyId),
  ]);
  if (!employee || !company) throw new UserError("Employee not found.");
  const tz = company.timezone;
  const name = `${employee.firstName} ${employee.lastName}`.trim();
  if (date > today(tz)) throw new UserError("Attendance cannot be recorded for a future date.");
  if (date < employee.joinDate) throw new UserError(`${name} joined on ${fmtDate(employee.joinDate)}; attendance cannot be recorded before that.`);
  if (employee.exitDate && date > employee.exitDate) throw new UserError(`${name} left on ${fmtDate(employee.exitDate)}; attendance cannot be recorded after that.`);
  if (input.status && !["PRESENT", "LATE", "HALF_DAY", "ABSENT"].includes(input.status)) throw new UserError("Status must be Present, Late, Half day or Absent.");

  const existing = await db.attendance.findUnique({ where: { employeeId_date: { employeeId, date } } });
  const note = input.note?.trim() || null;
  let data: Computed & { checkIn: Date | null; checkOut: Date | null };

  if (input.status === "ABSENT") {
    data = { checkIn: null, checkOut: null, status: "ABSENT", lateMinutes: 0, earlyLeaveMinutes: 0, workedMinutes: 0, overtimeMinutes: 0 };
  } else {
    if (!input.checkIn) throw new UserError("Enter a check-in time, or set the status to Absent.");
    if (input.checkOut && input.checkOut <= input.checkIn) throw new UserError("Check-out must be after check-in.");
    if (input.checkOut && input.checkOut.getTime() - input.checkIn.getTime() > 24 * 3_600_000) throw new UserError("A single attendance entry cannot be longer than 24 hours.");
    const shift = resolveShift(employee.shift, fallback);
    const off = await offDayResolver(companyId, date, date, policy);
    const c = recomputeAttendance({ day: date, checkIn: input.checkIn, checkOut: input.checkOut, shift, policy, tz, isOffDay: off(date, employee.branchId) });
    if (input.status) {
      c.status = input.status;
      if (input.status === "PRESENT") c.lateMinutes = 0;
    }
    data = { checkIn: input.checkIn, checkOut: input.checkOut, ...c };
  }

  const overtimeApproved = !!existing && existing.overtimeApproved && existing.overtimeMinutes === data.overtimeMinutes && data.overtimeMinutes > 0;
  const workMode = input.workMode ?? existing?.workMode ?? (employee.workMode === "REMOTE" ? "REMOTE" : "ONSITE");
  if (existing) return db.attendance.update({ where: { id: existing.id }, data: { ...data, overtimeApproved, source, workMode, note: note ?? existing.note } });
  return db.attendance.create({ data: { companyId, employeeId, date, ...data, overtimeApproved, source, workMode, note } });
}

/** Human summary of a row, used in notifications and audit entries. */
export function describeTimes(row: Pick<Attendance, "checkIn" | "checkOut" | "status">, tz: string): string {
  if (!row.checkIn) return row.status === "ABSENT" ? "absent" : row.status.toLowerCase();
  return `${fmtTime(row.checkIn, tz)} – ${row.checkOut ? fmtTime(row.checkOut, tz) : "no check-out"}`;
}
