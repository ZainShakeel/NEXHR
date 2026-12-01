"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, bool, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit } from "@/lib/notify";
import { monthName } from "@/lib/dates";
import { ACTIVE_STATUSES, ensureBalancesWithCarry, getLeaveContext, leaveYearLabel } from "@/lib/leave/balances";

function nonNegative(fd: FormData, key: string, label: string, opts: { integer?: boolean; max?: number } = {}): number {
  const raw = str(fd, key);
  if (raw === "") return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new UserError(`${label} must be zero or a positive number.`);
  if (opts.integer && !Number.isInteger(n)) throw new UserError(`${label} must be a whole number.`);
  if (opts.max != null && n > opts.max) throw new UserError(`${label} cannot be more than ${opts.max}.`);
  return n;
}

/** Create or update a leave type with every policy field. */
export async function saveLeaveType(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const name = reqStr(fd, "name", "Name");
    const code = reqStr(fd, "code", "Code").toUpperCase().replace(/\s+/g, "");
    if (!/^[A-Z0-9_-]{1,10}$/.test(code)) throw new UserError("Code must be 1-10 letters or digits, e.g. AL.");
    const color = str(fd, "color") || "#07845A";
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new UserError("Please pick a valid colour.");
    const accrual = str(fd, "accrual") === "MONTHLY" ? "MONTHLY" : "YEARLY";
    const gender = str(fd, "applicableGender");
    const applicableGender = gender === "MALE" || gender === "FEMALE" ? gender : "ALL";
    const isPaid = bool(fd, "isPaid");
    const carryForward = bool(fd, "carryForward");
    const daysPerYear = nonNegative(fd, "daysPerYear", "Days per year", { max: 366 });
    if (Math.round(daysPerYear * 2) !== daysPerYear * 2) throw new UserError("Days per year must be in steps of half a day.");
    const maxRaw = optStr(fd, "maxConsecutiveDays");
    const maxConsecutiveDays = maxRaw == null ? null : nonNegative(fd, "maxConsecutiveDays", "Maximum days per request", { integer: true, max: 366 });
    if (maxConsecutiveDays === 0) throw new UserError("Maximum days per request must be at least 1 (leave it empty for no limit).");

    const data = {
      name, code, color, daysPerYear, isPaid, accrual, carryForward,
      maxCarryForward: carryForward ? nonNegative(fd, "maxCarryForward", "Maximum carry forward", { max: 366 }) : 0,
      encashable: bool(fd, "encashable"),
      allowHalfDay: bool(fd, "allowHalfDay"),
      requiresAttachment: bool(fd, "requiresAttachment"),
      applicableGender,
      minNoticeDays: nonNegative(fd, "minNoticeDays", "Minimum notice", { integer: true, max: 365 }),
      maxConsecutiveDays,
      availableAfterMonths: nonNegative(fd, "availableAfterMonths", "Available after", { integer: true, max: 120 }),
      isActive: bool(fd, "isActive"),
    };

    const clash = await db.leaveType.findFirst({ where: { companyId: s.companyId, code, ...(id ? { id: { not: id } } : {}) }, select: { name: true } });
    if (clash) throw new UserError(`The code ${code} is already used by ${clash.name}.`);

    if (id) {
      const existing = await db.leaveType.findFirst({ where: { id, companyId: s.companyId } });
      if (!existing) throw new UserError("Leave type not found.");
      await db.leaveType.update({ where: { id }, data });
      await audit(s, "UPDATE", "LeaveType", id, `Updated leave type ${name} (${code})`);
    } else {
      const created = await db.leaveType.create({ data: { companyId: s.companyId, ...data } });
      await audit(s, "CREATE", "LeaveType", created.id, `Created leave type ${name} (${code}), ${daysPerYear} days per year`);
    }
    revalidatePath("/settings/leave");
    revalidatePath("/leave");
    return id ? "Leave type updated" : "Leave type created - run Allocate balances to give it to employees";
  });
}

/** Delete a leave type that has never been used; otherwise it must be deactivated. */
export async function deleteLeaveType(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const type = await db.leaveType.findFirst({ where: { id, companyId: s.companyId }, include: { _count: { select: { requests: true } } } });
    if (!type) throw new UserError("Leave type not found.");
    if (type._count.requests > 0) {
      throw new UserError(`${type.name} has ${type._count.requests} leave request${type._count.requests === 1 ? "" : "s"} and cannot be deleted. Deactivate it instead.`);
    }
    await db.leaveType.delete({ where: { id: type.id } });
    await audit(s, "DELETE", "LeaveType", id, `Deleted leave type ${type.name} (${type.code})`);
    revalidatePath("/settings/leave");
    revalidatePath("/leave");
    return "Leave type deleted";
  });
}

export async function setLeaveTypeActive(id: string, isActive: boolean): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const type = await db.leaveType.findFirst({ where: { id, companyId: s.companyId } });
    if (!type) throw new UserError("Leave type not found.");
    await db.leaveType.update({ where: { id: type.id }, data: { isActive } });
    await audit(s, "UPDATE", "LeaveType", id, `${isActive ? "Activated" : "Deactivated"} leave type ${type.name}`);
    revalidatePath("/settings/leave");
    revalidatePath("/leave");
    return isActive ? `${type.name} activated` : `${type.name} deactivated`;
  });
}

/** Gives every active employee a balance row for each active leave type in the current leave year. */
export async function allocateBalances(): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const { year, startMonth } = await getLeaveContext(s.companyId, s.company.timezone);
    const employees = await db.employee.findMany({ where: { companyId: s.companyId, status: { in: ACTIVE_STATUSES } }, select: { id: true } });
    let created = 0;
    for (const e of employees) created += await ensureBalancesWithCarry(s.companyId, e.id, year, s.company.timezone);
    const label = leaveYearLabel(year, startMonth);
    await audit(s, "CREATE", "LeaveBalance", null, `Allocated leave balances for ${label}: ${created} created across ${employees.length} employees`);
    revalidatePath("/leave");
    revalidatePath("/settings/leave");
    return created === 0
      ? `All ${employees.length} employees already have their ${label} balances`
      : `Created ${created} balance${created === 1 ? "" : "s"} for leave year ${label} (${employees.length} employees checked)`;
  });
}

export async function saveLeaveYearStart(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const month = Number(str(fd, "leaveYearStartMonth"));
    if (!Number.isInteger(month) || month < 1 || month > 12) throw new UserError("Please choose a month.");
    await db.companySettings.upsert({ where: { companyId: s.companyId }, update: { leaveYearStartMonth: month }, create: { companyId: s.companyId, leaveYearStartMonth: month } });
    await audit(s, "UPDATE", "CompanySettings", null, `Leave year now starts in ${monthName(month)}`);
    revalidatePath("/settings/leave");
    revalidatePath("/leave");
    return `Leave year now starts in ${monthName(month)}`;
  });
}
