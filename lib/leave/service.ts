/**
 * Leave business rules. Every server action in the leave module goes through these functions so the
 * rules live in one place. All of them throw UserError with a message that can be shown as-is.
 *
 * Contract with attendance/payroll (lib/calendar.ts): a day counts as leave only while the request is
 * APPROVED; LeaveBalance.used always equals the sum of APPROVED days of that type in that leave year.
 */
import { db } from "@/lib/db";
import { UserError } from "@/lib/action";
import type { Session } from "@/lib/session";
import { canManage, isAdmin } from "@/lib/permissions";
import { countWorkingDays } from "@/lib/calendar";
import { addMonths, diffDays, fmtDate, today, ymd } from "@/lib/dates";
import { fullName, round2 } from "@/lib/format";
import { saveUpload } from "@/lib/files";
import { appUrl, audit, notifyApprovers, notifyEmployees, sendMail } from "@/lib/notify";
import { availableOf, leaveYearOf } from "@/lib/leave-balances";
import { ACTIVE_STATUSES, ensureBalancesWithCarry, pendingByType, syncCarry } from "./balances";
import { fmtDays, fmtRange, type LeavePreview } from "./format";

export interface LeaveInput {
  employeeId: string;
  leaveTypeId: string;
  startDate: Date;
  endDate: Date;
  isHalfDay: boolean;
  reason: string;
  /** Raw FormData entry of the attachment input (optional) */
  file?: FormDataEntryValue | null;
  /** Admin applying for someone else: notice period and attachment rules are waived */
  onBehalf?: boolean;
  /** With onBehalf: approve straight away */
  autoApprove?: boolean;
}

const hasUpload = (f: FormDataEntryValue | null | undefined) => !!f && typeof f !== "string" && f.size > 0;

/**
 * Runs every rule for a prospective request. Fills `out` as it goes so the live preview can show the
 * day count and balance even when a later rule fails.
 */
async function evaluate(
  companyId: string,
  tz: string,
  input: Pick<LeaveInput, "employeeId" | "leaveTypeId" | "startDate" | "endDate" | "isHalfDay">,
  opts: { override: boolean; hasFile: boolean; checkAttachment: boolean },
  out: LeavePreview,
) {
  const [employee, type, settings] = await Promise.all([
    db.employee.findFirst({
      where: { id: input.employeeId, companyId },
      select: { id: true, firstName: true, lastName: true, email: true, gender: true, joinDate: true, exitDate: true, status: true, branchId: true, managerId: true },
    }),
    db.leaveType.findFirst({ where: { id: input.leaveTypeId, companyId } }),
    db.companySettings.findUnique({ where: { companyId }, select: { leaveYearStartMonth: true } }),
  ]);
  if (!employee) throw new UserError("Employee not found.");
  if (!type) throw new UserError("Please choose a leave type.");
  out.isPaid = type.isPaid;
  if (!ACTIVE_STATUSES.includes(employee.status)) throw new UserError("Leave can only be requested for active employees.");
  if (!type.isActive) throw new UserError(`${type.name} is no longer available.`);

  const { startDate, endDate } = input;
  if (startDate > endDate) throw new UserError("The end date cannot be before the start date.");
  if (startDate < employee.joinDate) throw new UserError(`Leave cannot start before the joining date (${fmtDate(employee.joinDate)}).`);
  if (employee.exitDate && endDate > employee.exitDate) throw new UserError(`Leave cannot extend beyond the last working day (${fmtDate(employee.exitDate)}).`);

  const startMonth = settings?.leaveYearStartMonth ?? 1;
  const year = leaveYearOf(startDate, startMonth);
  if (leaveYearOf(endDate, startMonth) !== year) {
    throw new UserError("These dates fall in two different leave years. Please submit one request for each year.");
  }

  // Balance first, so the preview can always show it.
  let available: number | null = null;
  let pending = 0;
  if (type.isPaid) {
    await ensureBalancesWithCarry(companyId, employee.id, year, tz);
    const [bal, pend] = await Promise.all([
      db.leaveBalance.findUnique({ where: { employeeId_leaveTypeId_year: { employeeId: employee.id, leaveTypeId: type.id, year } } }),
      pendingByType(employee.id, year, startMonth),
    ]);
    available = bal ? availableOf(bal) : 0;
    pending = pend.get(type.id) ?? 0;
    out.available = available;
    out.pending = pending;
  }

  if (type.applicableGender !== "ALL" && employee.gender && employee.gender.toUpperCase() !== type.applicableGender) {
    throw new UserError(`${type.name} is only available to ${type.applicableGender.toLowerCase()} employees.`);
  }
  if (type.availableAfterMonths > 0) {
    const eligibleFrom = addMonths(employee.joinDate, type.availableAfterMonths);
    if (startDate < eligibleFrom) {
      throw new UserError(`${type.name} is available after ${type.availableAfterMonths} month${type.availableAfterMonths === 1 ? "" : "s"} of service (from ${fmtDate(eligibleFrom)}).`);
    }
  }
  if (input.isHalfDay) {
    if (!type.allowHalfDay) throw new UserError(`${type.name} cannot be taken as a half day.`);
    if (ymd(startDate) !== ymd(endDate)) throw new UserError("A half day must start and end on the same date.");
  }

  const working = await countWorkingDays(companyId, startDate, endDate, employee.branchId);
  if (working === 0) throw new UserError("There are no working days in this period - it only covers weekends or holidays.");
  const days = input.isHalfDay ? 0.5 : working;
  out.days = days;

  if (type.maxConsecutiveDays != null && days > type.maxConsecutiveDays) {
    throw new UserError(`${type.name} is limited to ${fmtDays(type.maxConsecutiveDays)} per request (this request is ${fmtDays(days)}).`);
  }
  // Notice period. Types without one (e.g. sick leave) may also be requested for past dates.
  if (!opts.override && type.minNoticeDays > 0) {
    const notice = diffDays(startDate, today(tz));
    if (notice < type.minNoticeDays) {
      throw new UserError(`${type.name} must be requested at least ${fmtDays(type.minNoticeDays)} in advance.`);
    }
  }

  const clash = await db.leaveRequest.findFirst({
    where: { companyId, employeeId: employee.id, status: { in: ["PENDING", "APPROVED"] }, startDate: { lte: endDate }, endDate: { gte: startDate } },
    include: { leaveType: { select: { name: true } } },
  });
  if (clash) {
    throw new UserError(`This overlaps with ${clash.status === "APPROVED" ? "approved" : "pending"} ${clash.leaveType.name} on ${fmtRange(clash.startDate, clash.endDate)}.`);
  }

  if (type.isPaid && available != null) {
    const free = round2(available - pending);
    if (days > free) {
      const waiting = pending > 0 ? ` (${fmtDays(pending)} already awaiting approval)` : "";
      throw new UserError(
        free <= 0
          ? `There is no ${type.name} balance left${waiting}.`
          : `Only ${fmtDays(free)} of ${type.name} ${free === 1 || free === 0.5 ? "is" : "are"} available${waiting}, but this request needs ${fmtDays(days)}.`,
      );
    }
  }
  if (opts.checkAttachment && !opts.override && type.requiresAttachment && !opts.hasFile) {
    throw new UserError(`${type.name} requires a supporting document. Please attach a file.`);
  }
  return { employee, type, days, year, startMonth };
}

/** Day count, balance and the first rule (if any) the request would break - used by the apply form while typing. */
export async function previewLeave(
  s: Session,
  input: Pick<LeaveInput, "employeeId" | "leaveTypeId" | "startDate" | "endDate" | "isHalfDay" | "onBehalf">,
): Promise<LeavePreview> {
  const out: LeavePreview = { days: null, isPaid: true, available: null, pending: 0, error: null };
  const override = !!input.onBehalf || input.employeeId !== s.employeeId;
  if (override && !isAdmin(s)) throw new UserError("You do not have permission to do this.");
  try {
    await evaluate(s.companyId, s.company.timezone, input, { override, hasFile: false, checkAttachment: false }, out);
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    out.error = e.message;
  }
  return out;
}

/**
 * Validates and creates a leave request. Normally PENDING and sent to the approvers; an admin applying
 * on behalf of someone can have it approved immediately.
 */
export async function applyLeave(s: Session, input: LeaveInput): Promise<{ id: string; days: number; status: "PENDING" | "APPROVED" }> {
  const onBehalf = !!input.onBehalf;
  if (onBehalf) {
    if (!isAdmin(s)) throw new UserError("Only HR can apply for leave on behalf of an employee.");
  } else if (!s.employeeId || s.employeeId !== input.employeeId) {
    throw new UserError("You can only apply for your own leave.");
  }
  const reason = input.reason.trim();
  if (!reason) throw new UserError("Please give a reason for the leave.");
  if (reason.length > 1000) throw new UserError("The reason is too long (maximum 1000 characters).");

  const tz = s.company.timezone;
  const out: LeavePreview = { days: null, isPaid: true, available: null, pending: 0, error: null };
  const { employee, type, days } = await evaluate(s.companyId, tz, input, { override: onBehalf, hasFile: hasUpload(input.file), checkAttachment: true }, out);

  const fileId = await saveUpload(s, input.file ?? null, { ownerEmployeeId: employee.id });
  const req = await db.leaveRequest.create({
    data: {
      companyId: s.companyId, employeeId: employee.id, leaveTypeId: type.id, startDate: input.startDate, endDate: input.endDate,
      days, isHalfDay: input.isHalfDay, reason, fileId,
    },
  });
  const name = fullName(employee);
  const when = fmtRange(input.startDate, input.endDate);
  const what = `${fmtDays(days)} of ${type.name}`;

  if (onBehalf) await audit(s, "CREATE", "LeaveRequest", req.id, `Applied ${what} (${when}) on behalf of ${name}`);

  if (onBehalf && input.autoApprove) {
    try {
      await approveInTransaction(s.companyId, req.id, s.name, "Applied and approved by HR");
    } catch (e) {
      await db.leaveRequest.delete({ where: { id: req.id } }).catch(() => {});
      throw e;
    }
    await audit(s, "APPROVE", "LeaveRequest", req.id, `Approved ${what} (${when}) for ${name}`);
    if (employee.id !== s.employeeId) {
      await notifyEmployees([employee.id], { title: `${type.name} recorded for you`, body: `${s.name} added ${what} on ${when}.`, link: "/leave", type: "SUCCESS" });
    }
    return { id: req.id, days, status: "APPROVED" };
  }

  if (onBehalf && employee.id !== s.employeeId) {
    await notifyEmployees([employee.id], { title: "Leave request submitted for you", body: `${s.name} applied for ${what} on ${when}. It is awaiting approval.`, link: "/leave" });
  }
  await notifyApprovers(s.companyId, employee.id, {
    title: `Leave request from ${name}`, body: `${what}, ${when}. ${reason.slice(0, 140)}`, link: "/leave?tab=team", type: "ACTION",
  });
  return { id: req.id, days, status: "PENDING" };
}

/** PENDING -> APPROVED and `used += days`, atomically. Re-checks the balance for paid types. */
async function approveInTransaction(companyId: string, requestId: string, decidedByName: string, note: string | null) {
  const [req, company, settings] = await Promise.all([
    db.leaveRequest.findFirst({ where: { id: requestId, companyId }, include: { leaveType: true } }),
    db.company.findUnique({ where: { id: companyId }, select: { timezone: true } }),
    db.companySettings.findUnique({ where: { companyId }, select: { leaveYearStartMonth: true } }),
  ]);
  if (!req) throw new UserError("Leave request not found.");
  const year = leaveYearOf(req.startDate, settings?.leaveYearStartMonth ?? 1);
  await ensureBalancesWithCarry(companyId, req.employeeId, year, company?.timezone);

  await db.$transaction(async (tx) => {
    const claimed = await tx.leaveRequest.updateMany({
      where: { id: req.id, companyId, status: "PENDING" },
      data: { status: "APPROVED", decidedByName, decidedAt: new Date(), decisionNote: note },
    });
    if (claimed.count !== 1) throw new UserError("This request has already been decided.");
    const key = { employeeId_leaveTypeId_year: { employeeId: req.employeeId, leaveTypeId: req.leaveTypeId, year } };
    const bal = await tx.leaveBalance.findUnique({ where: key });
    if (req.leaveType.isPaid) {
      const available = bal ? availableOf(bal) : 0;
      if (req.days > available) {
        throw new UserError(`Not enough ${req.leaveType.name} balance: ${fmtDays(req.days)} requested, ${fmtDays(Math.max(0, available))} available. Adjust the balance or reject the request.`);
      }
    }
    if (bal) await tx.leaveBalance.update({ where: { id: bal.id }, data: { used: round2(bal.used + req.days) } });
    else await tx.leaveBalance.create({ data: { employeeId: req.employeeId, leaveTypeId: req.leaveTypeId, year, used: req.days } });
    await syncCarry(tx, req.employeeId, req.leaveTypeId, year);
  });
}

/**
 * Approve or reject a pending request. Admins decide for anyone, managers for their reporting line.
 * Nobody decides their own request, except an OWNER / HR admin who has no manager above them.
 */
export async function decideLeave(requestId: string, approve: boolean, note: string | null, s: Session): Promise<string> {
  const req = await db.leaveRequest.findFirst({
    where: { id: requestId, companyId: s.companyId },
    include: { leaveType: true, employee: { select: { id: true, firstName: true, lastName: true, email: true, managerId: true } } },
  });
  if (!req) throw new UserError("Leave request not found.");
  if (req.status !== "PENDING") throw new UserError(`This request has already been ${req.status.toLowerCase()}.`);

  if (s.employeeId && req.employeeId === s.employeeId) {
    if (!(isAdmin(s) && !req.employee.managerId)) throw new UserError("You cannot decide your own leave request - it has to be approved by your manager or HR.");
  } else if (!(await canManage(s, req.employeeId))) {
    throw new UserError("You do not have permission to decide this request.");
  }
  const cleanNote = note?.trim() || null;
  if (!approve && !cleanNote) throw new UserError("Please add a note explaining why the request is rejected.");

  const name = fullName(req.employee);
  const when = fmtRange(req.startDate, req.endDate);
  const what = `${fmtDays(req.days)} of ${req.leaveType.name}`;

  if (approve) {
    await approveInTransaction(s.companyId, req.id, s.name, cleanNote);
  } else {
    const done = await db.leaveRequest.updateMany({
      where: { id: req.id, companyId: s.companyId, status: "PENDING" },
      data: { status: "REJECTED", decidedByName: s.name, decidedAt: new Date(), decisionNote: cleanNote },
    });
    if (done.count !== 1) throw new UserError("This request has already been decided.");
  }

  const verb = approve ? "approved" : "rejected";
  await audit(s, approve ? "APPROVE" : "REJECT", "LeaveRequest", req.id, `${approve ? "Approved" : "Rejected"} ${what} (${when}) for ${name}`);
  if (req.employeeId !== s.employeeId) {
    await notifyEmployees([req.employeeId], {
      title: `Your leave request was ${verb}`,
      body: `${what}, ${when}${cleanNote ? ` - ${cleanNote}` : ""}`,
      link: "/leave", type: approve ? "SUCCESS" : "WARNING",
    });
    await sendMail({
      to: req.employee.email, companyId: s.companyId,
      subject: `Leave ${verb}: ${req.leaveType.name}, ${when}`,
      text: [
        `Hi ${req.employee.firstName},`, "",
        `Your request for ${what} (${when}) has been ${verb} by ${s.name}.`,
        cleanNote ? `Note: ${cleanNote}` : "", "",
        `View your leave: ${appUrl("/leave")}`, "", s.company.name,
      ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n"),
    });
  }
  return `Leave ${verb}`;
}

/**
 * Cancel a request. The employee may withdraw a PENDING request or an APPROVED one that has not started;
 * admins may cancel any pending/approved request. Cancelling approved leave gives the days back.
 */
export async function cancelLeave(requestId: string, s: Session): Promise<string> {
  const req = await db.leaveRequest.findFirst({
    where: { id: requestId, companyId: s.companyId },
    include: { leaveType: true, employee: { select: { id: true, firstName: true, lastName: true, managerId: true } } },
  });
  if (!req) throw new UserError("Leave request not found.");
  if (req.status !== "PENDING" && req.status !== "APPROVED") throw new UserError(`This request is already ${req.status.toLowerCase()}.`);

  const admin = isAdmin(s);
  const own = !!s.employeeId && req.employeeId === s.employeeId;
  if (!admin) {
    if (!own) throw new UserError("You can only cancel your own leave requests.");
    if (req.status === "APPROVED" && req.startDate <= today(s.company.timezone)) {
      throw new UserError("This leave has already started. Please ask HR to cancel it.");
    }
  }
  const wasApproved = req.status === "APPROVED";
  const settings = await db.companySettings.findUnique({ where: { companyId: s.companyId }, select: { leaveYearStartMonth: true } });
  const year = leaveYearOf(req.startDate, settings?.leaveYearStartMonth ?? 1);

  await db.$transaction(async (tx) => {
    const done = await tx.leaveRequest.updateMany({
      where: { id: req.id, companyId: s.companyId, status: req.status },
      data: { status: "CANCELLED", decidedByName: s.name, decidedAt: new Date(), decisionNote: own ? "Cancelled by the employee" : `Cancelled by ${s.name}` },
    });
    if (done.count !== 1) throw new UserError("This request was just updated by someone else. Please refresh and try again.");
    if (wasApproved) {
      const bal = await tx.leaveBalance.findUnique({ where: { employeeId_leaveTypeId_year: { employeeId: req.employeeId, leaveTypeId: req.leaveTypeId, year } } });
      if (bal) {
        await tx.leaveBalance.update({ where: { id: bal.id }, data: { used: round2(Math.max(0, bal.used - req.days)) } });
        await syncCarry(tx, req.employeeId, req.leaveTypeId, year);
      }
    }
  });

  const name = fullName(req.employee);
  const when = fmtRange(req.startDate, req.endDate);
  const what = `${fmtDays(req.days)} of ${req.leaveType.name}`;
  const restored = wasApproved ? ` ${fmtDays(req.days)} returned to the balance.` : "";
  if (own) {
    await notifyApprovers(s.companyId, req.employeeId, { title: `${name} cancelled a leave request`, body: `${what}, ${when}.`, link: "/leave?tab=team" });
  } else {
    await audit(s, "CANCEL", "LeaveRequest", req.id, `Cancelled ${what} (${when}) for ${name}`);
    await notifyEmployees([req.employeeId], { title: "Your leave was cancelled", body: `${s.name} cancelled ${what} on ${when}.${restored}`, link: "/leave", type: "WARNING" });
    if (req.employee.managerId && req.employee.managerId !== s.employeeId) {
      await notifyEmployees([req.employee.managerId], { title: `Leave cancelled for ${name}`, body: `${what}, ${when} was cancelled by ${s.name}.`, link: "/leave?tab=team" });
    }
  }
  return wasApproved ? `Leave cancelled.${restored}` : "Leave request cancelled";
}

/** Admin: add a signed number of days to a balance's `adjusted` column (audited, employee notified). */
export async function adjustBalance(s: Session, input: { employeeId: string; leaveTypeId: string; year: number; delta: number; reason: string }): Promise<string> {
  if (!isAdmin(s)) throw new UserError("You do not have permission to do this.");
  const { delta, year } = input;
  if (!Number.isFinite(delta) || delta === 0) throw new UserError("Enter the number of days to add (or a negative number to deduct).");
  if (Math.round(delta * 2) !== delta * 2) throw new UserError("Adjustments must be in steps of half a day.");
  if (Math.abs(delta) > 365) throw new UserError("That adjustment is too large.");
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new UserError("Invalid leave year.");
  const reason = input.reason.trim();
  if (!reason) throw new UserError("Please give a reason for the adjustment.");

  const [employee, type] = await Promise.all([
    db.employee.findFirst({ where: { id: input.employeeId, companyId: s.companyId }, select: { id: true, firstName: true, lastName: true } }),
    db.leaveType.findFirst({ where: { id: input.leaveTypeId, companyId: s.companyId } }),
  ]);
  if (!employee || !type) throw new UserError("Employee or leave type not found.");
  await ensureBalancesWithCarry(s.companyId, employee.id, year, s.company.timezone);

  const after = await db.$transaction(async (tx) => {
    const key = { employeeId_leaveTypeId_year: { employeeId: employee.id, leaveTypeId: type.id, year } };
    const bal = (await tx.leaveBalance.findUnique({ where: key })) ?? (await tx.leaveBalance.create({ data: { employeeId: employee.id, leaveTypeId: type.id, year } }));
    const next = { ...bal, adjusted: round2(bal.adjusted + delta) };
    if (type.isPaid && delta < 0 && availableOf(next) < 0) {
      throw new UserError(`Only ${fmtDays(Math.max(0, availableOf(bal)))} ${availableOf(bal) === 1 ? "is" : "are"} left, so ${fmtDays(Math.abs(delta))} cannot be deducted.`);
    }
    await tx.leaveBalance.update({ where: { id: bal.id }, data: { adjusted: next.adjusted } });
    await syncCarry(tx, employee.id, type.id, year);
    return availableOf(next);
  });

  const signed = `${delta > 0 ? "+" : "-"}${fmtDays(Math.abs(delta))}`;
  await audit(s, "UPDATE", "LeaveBalance", null, `Adjusted ${type.name} ${year} balance of ${fullName(employee)} by ${signed}: ${reason}`);
  if (employee.id !== s.employeeId) {
    await notifyEmployees([employee.id], {
      title: `Your ${type.name} balance was adjusted`, body: `${signed} by ${s.name} (${reason}). Available now: ${fmtDays(after)}.`, link: "/leave",
    });
  }
  return `Balance adjusted by ${signed}`;
}
