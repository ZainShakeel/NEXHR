"use server";
import { revalidatePath } from "next/cache";
import { act, bool, numOf, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requireSession } from "@/lib/session";
import { assertAdmin, myEmployeeId } from "@/lib/permissions";
import { parseDate } from "@/lib/dates";
import { adjustBalance, applyLeave, cancelLeave, decideLeave, previewLeave } from "@/lib/leave/service";
import { fmtDays } from "@/lib/leave/format";

function readDates(fd: FormData) {
  const isHalfDay = bool(fd, "isHalfDay");
  const startDate = parseDate(str(fd, "startDate"));
  if (!startDate) throw new UserError("Please choose the start date.");
  // The "to" input is disabled for half days, so it is not submitted.
  const endDate = isHalfDay ? startDate : parseDate(str(fd, "endDate"));
  if (!endDate) throw new UserError("Please choose the end date.");
  return { startDate, endDate, isHalfDay };
}

/** Employee applies for their own leave. */
export async function submitLeave(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const employeeId = myEmployeeId(s);
    const r = await applyLeave(s, {
      employeeId, leaveTypeId: reqStr(fd, "leaveTypeId", "Leave type"), ...readDates(fd),
      reason: reqStr(fd, "reason", "Reason"), file: fd.get("file"),
    });
    revalidatePath("/leave");
    return `Request for ${fmtDays(r.days)} sent for approval`;
  });
}

/** Admin applies for any employee, optionally approving straight away. */
export async function submitLeaveOnBehalf(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const r = await applyLeave(s, {
      employeeId: reqStr(fd, "employeeId", "Employee"), leaveTypeId: reqStr(fd, "leaveTypeId", "Leave type"), ...readDates(fd),
      reason: reqStr(fd, "reason", "Reason"), file: fd.get("file"), onBehalf: true, autoApprove: bool(fd, "autoApprove"),
    });
    revalidatePath("/leave");
    return r.status === "APPROVED" ? `${fmtDays(r.days)} of leave recorded and approved` : `Request for ${fmtDays(r.days)} created`;
  });
}

/** Live day count + balance for the apply form. `data` is a LeavePreview. */
export async function previewLeaveAction(input: { employeeId?: string; leaveTypeId: string; start: string; end: string; half: boolean }): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const employeeId = input.employeeId || myEmployeeId(s);
    const startDate = parseDate(input.start);
    const endDate = input.half ? startDate : parseDate(input.end);
    if (!startDate || !endDate || !input.leaveTypeId) throw new UserError("Choose a leave type and dates.");
    const data = await previewLeave(s, { employeeId, leaveTypeId: String(input.leaveTypeId), startDate, endDate, isHalfDay: !!input.half, onBehalf: !!input.employeeId });
    return { data };
  });
}

export async function approveLeave(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const msg = await decideLeave(id, true, null, s);
    revalidatePath("/leave");
    return msg;
  });
}

/** Bound with the request id; the form supplies the note. */
export async function rejectLeave(id: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const msg = await decideLeave(id, false, reqStr(fd, "note", "A note"), s);
    revalidatePath("/leave");
    return msg;
  });
}

export async function cancelLeaveRequest(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const msg = await cancelLeave(id, s);
    revalidatePath("/leave");
    return msg;
  });
}

export async function adjustLeaveBalance(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    let delta: number;
    try { delta = numOf(fd, "delta"); } catch { throw new UserError("Days must be a number, for example 2 or -1.5."); }
    const msg = await adjustBalance(s, {
      employeeId: reqStr(fd, "employeeId", "Employee"), leaveTypeId: reqStr(fd, "leaveTypeId", "Leave type"),
      year: Number(str(fd, "year")), delta, reason: reqStr(fd, "reason", "Reason"),
    });
    revalidatePath("/leave");
    return msg;
  });
}
