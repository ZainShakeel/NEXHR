"use server";
import { revalidatePath } from "next/cache";
import type { AttendanceStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { act, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requireSession, type Session } from "@/lib/session";
import { assertAdmin, getTeamIds, isAdmin, myEmployeeId } from "@/lib/permissions";
import { audit, notifyApprovers, notifyEmployees } from "@/lib/notify";
import { fmtDate, monthRange, parseDate, today } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { buildPunchTimes, describeTimes, getDefaultShift, resolveShift, shiftWindow, upsertManualAttendance } from "@/lib/attendance/engine";
import { parseMonth, requestTypeLabel, REQUEST_TYPES } from "@/lib/attendance/ui";

const time = (fd: FormData, k: string) => { const v = str(fd, k); return /^\d{2}:\d{2}$/.test(v) ? v : null; };

// ── Regularisation requests ──

export async function requestCorrection(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const employeeId = myEmployeeId(s);
    const tz = s.company.timezone;
    const type = str(fd, "type");
    if (!REQUEST_TYPES.some((t) => t.value === type)) throw new UserError("Choose a request type.");
    const date = parseDate(fd.get("date"));
    if (!date) throw new UserError("Date is required.");
    if (date > today(tz)) throw new UserError("You can only request a correction for today or a past date.");
    const reason = reqStr(fd, "reason", "Reason");
    if (reason.length < 5) throw new UserError("Please give a short reason for the request.");
    const inTime = time(fd, "inTime"), outTime = time(fd, "outTime");
    if (type !== "WORK_FROM_HOME" && !inTime && !outTime) throw new UserError("Enter the check-in and/or check-out time you are requesting.");

    const emp = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId }, select: { joinDate: true, firstName: true, lastName: true } });
    if (!emp) throw new UserError("Employee profile not found.");
    if (date < emp.joinDate) throw new UserError(`You joined on ${fmtDate(emp.joinDate)}; choose a date on or after that.`);
    const dup = await db.attendanceRequest.count({ where: { companyId: s.companyId, employeeId, date, status: "PENDING" } });
    if (dup) throw new UserError(`You already have a pending request for ${fmtDate(date)}. Cancel it first to submit a new one.`);

    const { checkIn, checkOut } = buildPunchTimes(date, inTime, outTime, tz);
    // Only a check-out given: it may be past midnight relative to the existing check-in.
    let requestedOut = checkOut;
    if (!checkIn && requestedOut) {
      const existing = await db.attendance.findUnique({ where: { employeeId_date: { employeeId, date } }, select: { checkIn: true } });
      if (existing?.checkIn && requestedOut <= existing.checkIn) requestedOut = new Date(requestedOut.getTime() + 86_400_000);
    }
    await db.attendanceRequest.create({ data: { companyId: s.companyId, employeeId, date, type, requestedIn: checkIn, requestedOut, reason } });
    await notifyApprovers(s.companyId, employeeId, {
      title: `${fullName(emp)} requested an attendance correction`,
      body: `${requestTypeLabel(type)} for ${fmtDate(date)} — ${reason.slice(0, 140)}`,
      link: "/attendance?tab=team", type: "ACTION",
    });
    revalidatePath("/attendance");
    return "Request sent for approval";
  });
}

export async function cancelRequest(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const employeeId = myEmployeeId(s);
    const r = await db.attendanceRequest.updateMany({ where: { id, companyId: s.companyId, employeeId, status: "PENDING" }, data: { status: "CANCELLED" } });
    if (!r.count) throw new UserError("Only a pending request can be cancelled.");
    revalidatePath("/attendance");
    return "Request cancelled";
  });
}

/** Admins decide any request; managers only those of their reporting line (never their own). */
async function loadDecidable(s: Session, id: string) {
  const req = await db.attendanceRequest.findFirst({ where: { id, companyId: s.companyId }, include: { employee: { select: { firstName: true, lastName: true } } } });
  if (!req) throw new UserError("Request not found.");
  if (!isAdmin(s)) {
    if (req.employeeId === s.employeeId) throw new UserError("You cannot decide your own request. It must be approved by your manager or HR.");
    if (!(await getTeamIds(s)).includes(req.employeeId)) throw new UserError("You do not have permission to do this.");
  }
  if (req.status !== "PENDING") throw new UserError(`This request was already ${req.status.toLowerCase()}.`);
  return req;
}

export async function approveRequest(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const req = await loadDecidable(s, id);
    const tz = s.company.timezone;
    const existing = await db.attendance.findUnique({ where: { employeeId_date: { employeeId: req.employeeId, date: req.date } } });
    let checkIn = req.requestedIn ?? existing?.checkIn ?? null;
    let checkOut = req.requestedOut ?? existing?.checkOut ?? null;
    const wfh = req.type === "WORK_FROM_HOME";
    if (wfh && (!checkIn || !checkOut)) {
      // A work-from-home day without times is a full present day on the employee's shift.
      const [emp, fallback] = await Promise.all([
        db.employee.findFirst({ where: { id: req.employeeId, companyId: s.companyId }, include: { shift: true } }),
        getDefaultShift(s.companyId),
      ]);
      const w = shiftWindow(req.date, resolveShift(emp?.shift, fallback), tz);
      checkIn ??= w.start;
      checkOut ??= w.end;
      if (checkOut <= checkIn) checkOut = null;
    }
    if (!checkIn) throw new UserError("This request has no check-in time and there is no punch on that day. Reject it, or add the entry from the Daily log.");
    if (checkOut && checkOut <= checkIn) throw new UserError("The requested check-out is not after the check-in. Reject the request or correct the entry from the Daily log.");

    const row = await upsertManualAttendance(s.companyId, req.employeeId, req.date, {
      checkIn, checkOut, workMode: wfh ? "REMOTE" : null, note: `${requestTypeLabel(req.type)} approved by ${s.name}`,
    }, "REGULARIZED");
    await db.attendanceRequest.update({ where: { id: req.id }, data: { status: "APPROVED", decidedByName: s.name, decidedAt: new Date() } });
    await notifyEmployees([req.employeeId], {
      title: "Attendance request approved",
      body: `${requestTypeLabel(req.type)} for ${fmtDate(req.date)} was approved by ${s.name} (${describeTimes(row, tz)}).`,
      link: "/attendance?tab=my", type: "SUCCESS",
    });
    await audit(s, "APPROVE", "AttendanceRequest", req.id, `Approved ${requestTypeLabel(req.type).toLowerCase()} request of ${fullName(req.employee)} for ${fmtDate(req.date)}`);
    revalidatePath("/attendance");
    revalidatePath("/dashboard");
    return "Request approved and attendance updated";
  });
}

export async function rejectRequest(id: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const req = await loadDecidable(s, id);
    const note = reqStr(fd, "note", "Reason for rejection");
    await db.attendanceRequest.update({ where: { id: req.id }, data: { status: "REJECTED", decidedByName: s.name, decidedAt: new Date(), decisionNote: note } });
    await notifyEmployees([req.employeeId], {
      title: "Attendance request rejected",
      body: `${requestTypeLabel(req.type)} for ${fmtDate(req.date)} was rejected by ${s.name}: ${note.slice(0, 160)}`,
      link: "/attendance?tab=my", type: "WARNING",
    });
    await audit(s, "REJECT", "AttendanceRequest", req.id, `Rejected ${requestTypeLabel(req.type).toLowerCase()} request of ${fullName(req.employee)} for ${fmtDate(req.date)}`);
    revalidatePath("/attendance");
    return "Request rejected";
  });
}

// ── Admin: daily log ──

const STATUSES: AttendanceStatus[] = ["PRESENT", "LATE", "HALF_DAY", "ABSENT"];

export async function saveEntry(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const tz = s.company.timezone;
    const employeeId = reqStr(fd, "employeeId", "Employee");
    const emp = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId }, select: { id: true, firstName: true, lastName: true } });
    if (!emp) throw new UserError("Employee not found.");
    const date = parseDate(fd.get("date"));
    if (!date) throw new UserError("Date is required.");
    const statusRaw = str(fd, "status");
    const status = STATUSES.find((x) => x === statusRaw) ?? null;
    const inTime = time(fd, "inTime"), outTime = time(fd, "outTime");
    if (status !== "ABSENT" && outTime && !inTime) throw new UserError("Enter the check-in time as well.");
    const { checkIn, checkOut } = buildPunchTimes(date, inTime, outTime, tz);
    const row = await upsertManualAttendance(s.companyId, emp.id, date, { checkIn, checkOut, status, note: str(fd, "note") || null }, "MANUAL");
    await notifyEmployees([emp.id], {
      title: "Your attendance was updated",
      body: `${s.name} updated your attendance for ${fmtDate(date)}: ${describeTimes(row, tz)}.`,
      link: "/attendance?tab=my",
    });
    await audit(s, "UPDATE", "Attendance", row.id, `Set attendance of ${fullName(emp)} for ${fmtDate(date)}: ${describeTimes(row, tz)}`);
    revalidatePath("/attendance");
    revalidatePath("/dashboard");
    return "Attendance saved";
  });
}

export async function markAbsent(employeeId: string, dateStr: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const emp = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId }, select: { id: true, firstName: true, lastName: true } });
    const date = parseDate(dateStr);
    if (!emp || !date) throw new UserError("Employee not found.");
    const row = await upsertManualAttendance(s.companyId, emp.id, date, { checkIn: null, checkOut: null, status: "ABSENT", note: `Marked absent by ${s.name}` }, "MANUAL");
    await notifyEmployees([emp.id], {
      title: `You were marked absent on ${fmtDate(date)}`,
      body: "If this is not right, request a correction from the Attendance page.",
      link: "/attendance?tab=my", type: "WARNING",
    });
    await audit(s, "UPDATE", "Attendance", row.id, `Marked ${fullName(emp)} absent on ${fmtDate(date)}`);
    revalidatePath("/attendance");
    return "Marked absent";
  });
}

/** Removes a row so the day falls back to what the calendar derives (leave / holiday / weekend / absent). */
export async function deleteEntry(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const row = await db.attendance.findFirst({ where: { id, companyId: s.companyId }, include: { employee: { select: { firstName: true, lastName: true } } } });
    if (!row) throw new UserError("Entry not found.");
    await db.attendance.delete({ where: { id: row.id } });
    await audit(s, "DELETE", "Attendance", row.id, `Removed attendance entry of ${fullName(row.employee)} for ${fmtDate(row.date)}`);
    revalidatePath("/attendance");
    revalidatePath("/dashboard");
    return "Entry removed";
  });
}

// ── Admin: overtime ──

export async function setOvertimeApproved(id: string, approved: boolean): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const row = await db.attendance.findFirst({ where: { id, companyId: s.companyId }, include: { employee: { select: { firstName: true, lastName: true } } } });
    if (!row || row.overtimeMinutes <= 0) throw new UserError("Overtime entry not found.");
    await db.attendance.update({ where: { id: row.id }, data: { overtimeApproved: approved } });
    await audit(s, approved ? "APPROVE" : "UPDATE", "Attendance", row.id, `${approved ? "Approved" : "Unapproved"} ${row.overtimeMinutes} min overtime of ${fullName(row.employee)} on ${fmtDate(row.date)}`);
    revalidatePath("/attendance");
    return approved ? "Overtime approved" : "Overtime approval removed";
  });
}

export async function approveAllOvertime(monthValue: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const { year, month } = parseMonth(monthValue, s.company.timezone);
    const { start, end } = monthRange(year, month);
    const r = await db.attendance.updateMany({
      where: { companyId: s.companyId, date: { gte: start, lte: end }, overtimeMinutes: { gt: 0 }, overtimeApproved: false },
      data: { overtimeApproved: true },
    });
    if (!r.count) return "Nothing to approve";
    await audit(s, "APPROVE", "Attendance", null, `Approved all pending overtime (${r.count} entries) for ${monthValue}`);
    revalidatePath("/attendance");
    return `Approved ${r.count} overtime ${r.count === 1 ? "entry" : "entries"}`;
  });
}
