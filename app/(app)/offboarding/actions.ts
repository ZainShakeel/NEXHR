"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, bool, optNum, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requireSession, type Session } from "@/lib/session";
import { assertAdmin, myEmployeeId } from "@/lib/permissions";
import { audit, notifyAdmins, notifyApprovers, notifyEmployees } from "@/lib/notify";
import { applyChecklist, exitEmployee } from "@/lib/employees";
import { fmtDate, parseDate, today } from "@/lib/dates";
import { fullName, humanize, money, round2 } from "@/lib/format";
import { computeSettlement, customLinesOf, toJson, type SettlementLine } from "@/lib/offboarding/settlement";

const TYPES = ["RESIGNATION", "TERMINATION", "CONTRACT_END", "RETIREMENT"];
const refresh = () => { revalidatePath("/offboarding", "layout"); revalidatePath("/onboarding"); };

async function assertNoOpenSeparation(companyId: string, employeeId: string) {
  const open = await db.separation.findFirst({ where: { companyId, employeeId, completed: false, status: { in: ["PENDING", "APPROVED"] } }, select: { status: true } });
  if (open) throw new UserError(open.status === "PENDING" ? "A separation request is already waiting for a decision." : "A separation has already been approved for this employee.");
}
async function ownSeparation(s: Session, id: string) {
  const sep = await db.separation.findFirst({ where: { id, companyId: s.companyId }, include: { employee: true } });
  if (!sep) throw new UserError("Separation not found.");
  return sep;
}

/** Marks the separation approved: notice-period status, offboarding checklist, notifications. */
async function approveCore(s: Session, sep: Awaited<ReturnType<typeof ownSeparation>>, lastWorkingDay: Date, note: string | null) {
  await db.separation.update({ where: { id: sep.id }, data: { status: "APPROVED", lastWorkingDay, decidedByName: s.name, decidedAt: new Date(), decisionNote: note } });
  const emp = sep.employee;
  if (emp.status === "ACTIVE" || emp.status === "PROBATION") {
    await db.employee.update({ where: { id: emp.id }, data: { status: "NOTICE_PERIOD" } });
    await db.jobHistory.create({ data: { employeeId: emp.id, type: "STATUS_CHANGE", effectiveDate: today(s.company.timezone), fromValue: humanize(emp.status), toValue: "Notice period", note: `${humanize(sep.type)} approved — last working day ${fmtDate(lastWorkingDay)}`, createdByName: s.name } });
  }
  const existing = await db.employeeTask.count({ where: { companyId: s.companyId, employeeId: emp.id, type: "OFFBOARDING", status: "PENDING" } });
  const tasks = existing > 0 ? 0 : await applyChecklist(s.companyId, emp.id, "OFFBOARDING", lastWorkingDay);
  const name = fullName(emp);
  await notifyEmployees([emp.id], { title: `Your ${humanize(sep.type).toLowerCase()} has been approved`, body: `Last working day: ${fmtDate(lastWorkingDay)}${tasks ? ". Please complete your offboarding tasks." : ""}`, link: "/offboarding", type: "INFO" });
  if (emp.managerId && emp.managerId !== s.employeeId) {
    await notifyEmployees([emp.managerId], { title: `${name} is leaving`, body: `Last working day: ${fmtDate(lastWorkingDay)}${tasks ? ". You may have offboarding tasks to complete." : ""}`, link: `/offboarding/${sep.id}`, type: "ACTION" });
  }
  return tasks;
}

// ───────────────────────────── Employee ─────────────────────────────

export async function submitResignation(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const employeeId = myEmployeeId(s);
    const emp = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId } });
    if (!emp) throw new UserError("Your employee profile was not found.");
    if (!["ACTIVE", "PROBATION"].includes(emp.status)) throw new UserError("A resignation can only be submitted while you are an active employee.");
    await assertNoOpenSeparation(s.companyId, employeeId);
    const noticeDate = today(s.company.timezone);
    const lastWorkingDay = parseDate(fd.get("lastWorkingDay"));
    if (!lastWorkingDay) throw new UserError("Please choose your proposed last working day.");
    if (lastWorkingDay < noticeDate) throw new UserError("The last working day cannot be in the past.");
    const reason = reqStr(fd, "reason", "Reason");
    const sep = await db.separation.create({ data: { companyId: s.companyId, employeeId, type: "RESIGNATION", noticeDate, lastWorkingDay, reason, status: "PENDING" } });
    await notifyApprovers(s.companyId, employeeId, { title: `${fullName(emp)} has resigned`, body: `Proposed last working day: ${fmtDate(lastWorkingDay)}`, link: `/offboarding/${sep.id}`, type: "ACTION" });
    await audit(s, "CREATE", "Separation", sep.id, `${fullName(emp)} submitted a resignation (last day ${fmtDate(lastWorkingDay)})`);
    refresh();
    return "Your resignation has been submitted";
  });
}

export async function withdrawResignation(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const sep = await ownSeparation(s, id);
    if (!s.employeeId || sep.employeeId !== s.employeeId) throw new UserError("You can only withdraw your own resignation.");
    if (sep.status !== "PENDING") throw new UserError("Only a pending resignation can be withdrawn. Please talk to HR.");
    await db.separation.update({ where: { id }, data: { status: "CANCELLED", decidedAt: new Date(), decidedByName: s.name, decisionNote: "Withdrawn by the employee" } });
    await notifyApprovers(s.companyId, sep.employeeId, { title: `${fullName(sep.employee)} withdrew their resignation`, link: `/offboarding/${id}` });
    await audit(s, "UPDATE", "Separation", id, `${fullName(sep.employee)} withdrew their resignation`);
    refresh();
    return "Resignation withdrawn";
  });
}

// ───────────────────────────── Admin ─────────────────────────────

export async function initiateSeparation(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const emp = await db.employee.findFirst({ where: { id: reqStr(fd, "employeeId", "Employee"), companyId: s.companyId } });
    if (!emp) throw new UserError("Employee not found.");
    if (emp.status === "RESIGNED" || emp.status === "TERMINATED") throw new UserError("This employee has already left the company.");
    await assertNoOpenSeparation(s.companyId, emp.id);
    const type = TYPES.includes(str(fd, "type")) ? str(fd, "type") : "TERMINATION";
    const noticeDate = parseDate(fd.get("noticeDate"));
    const lastWorkingDay = parseDate(fd.get("lastWorkingDay"));
    if (!noticeDate || !lastWorkingDay) throw new UserError("Please enter the notice date and the last working day.");
    if (lastWorkingDay < noticeDate) throw new UserError("The last working day cannot be before the notice date.");
    if (lastWorkingDay < emp.joinDate) throw new UserError("The last working day cannot be before the joining date.");
    const approveNow = bool(fd, "approveNow");
    if (approveNow && emp.id === s.employeeId && s.role !== "OWNER") throw new UserError("Another admin must approve your own separation. Untick \"Approve immediately\".");
    const sep = await db.separation.create({ data: { companyId: s.companyId, employeeId: emp.id, type, noticeDate, lastWorkingDay, reason: optStr(fd, "reason"), status: "PENDING" } });
    await audit(s, "CREATE", "Separation", sep.id, `Initiated ${humanize(type).toLowerCase()} for ${fullName(emp)} (last day ${fmtDate(lastWorkingDay)})`);
    let message = "Separation recorded and waiting for approval";
    if (approveNow) {
      const tasks = await approveCore(s, { ...sep, employee: emp }, lastWorkingDay, null);
      await audit(s, "APPROVE", "Separation", sep.id, `Approved ${humanize(type).toLowerCase()} of ${fullName(emp)}`);
      message = `Separation approved${tasks ? ` — ${tasks} offboarding tasks created` : ""}`;
    } else {
      await notifyAdmins(s.companyId, { title: `Separation initiated: ${fullName(emp)}`, body: `${humanize(type)} · last day ${fmtDate(lastWorkingDay)}`, link: `/offboarding/${sep.id}`, type: "ACTION" }, s.userId);
    }
    refresh();
    return message;
  });
}

export async function approveSeparation(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const sep = await ownSeparation(s, reqStr(fd, "id", "Separation"));
    if (sep.status !== "PENDING") throw new UserError("This separation has already been decided.");
    if (sep.employeeId === s.employeeId && s.role !== "OWNER") throw new UserError("Another admin must decide your own separation.");
    const lastWorkingDay = parseDate(fd.get("lastWorkingDay")) ?? sep.lastWorkingDay;
    if (lastWorkingDay < sep.noticeDate) throw new UserError("The last working day cannot be before the notice date.");
    const tasks = await approveCore(s, sep, lastWorkingDay, optStr(fd, "note"));
    await audit(s, "APPROVE", "Separation", sep.id, `Approved ${humanize(sep.type).toLowerCase()} of ${fullName(sep.employee)} (last day ${fmtDate(lastWorkingDay)})`);
    refresh();
    return `Separation approved${tasks ? ` — ${tasks} offboarding tasks created` : ""}`;
  });
}

export async function rejectSeparation(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const sep = await ownSeparation(s, reqStr(fd, "id", "Separation"));
    if (sep.status !== "PENDING") throw new UserError("This separation has already been decided.");
    if (sep.employeeId === s.employeeId && s.role !== "OWNER") throw new UserError("Another admin must decide your own separation.");
    const note = reqStr(fd, "note", "Note");
    await db.separation.update({ where: { id: sep.id }, data: { status: "REJECTED", decidedByName: s.name, decidedAt: new Date(), decisionNote: note } });
    await notifyEmployees([sep.employeeId], { title: `Your ${humanize(sep.type).toLowerCase()} request was not approved`, body: note, link: "/offboarding", type: "WARNING" });
    await audit(s, "REJECT", "Separation", sep.id, `Rejected ${humanize(sep.type).toLowerCase()} of ${fullName(sep.employee)}`);
    refresh();
    return "Separation rejected";
  });
}

/** Cancels a pending or approved (not yet completed) separation and puts the employee back to work. */
export async function cancelSeparation(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const sep = await ownSeparation(s, id);
    if (sep.completed) throw new UserError("The exit has already been completed and cannot be cancelled.");
    if (!["PENDING", "APPROVED"].includes(sep.status)) throw new UserError("This separation is no longer active.");
    await db.separation.update({ where: { id }, data: { status: "CANCELLED", decidedByName: s.name, decidedAt: new Date(), decisionNote: sep.status === "APPROVED" ? "Approved separation cancelled by HR" : "Cancelled by HR" } });
    if (sep.status === "APPROVED") {
      const emp = sep.employee;
      if (emp.status === "NOTICE_PERIOD") {
        const now = today(s.company.timezone);
        const back = !emp.confirmationDate && emp.probationEndDate && emp.probationEndDate > now ? "PROBATION" : "ACTIVE";
        await db.employee.update({ where: { id: emp.id }, data: { status: back } });
        await db.jobHistory.create({ data: { employeeId: emp.id, type: "STATUS_CHANGE", effectiveDate: now, fromValue: "Notice period", toValue: humanize(back), note: "Separation cancelled", createdByName: s.name } });
      }
      await db.employeeTask.deleteMany({ where: { companyId: s.companyId, employeeId: emp.id, type: "OFFBOARDING", status: "PENDING" } });
    }
    await notifyEmployees([sep.employeeId], { title: "Your separation has been cancelled", body: "You remain an active employee.", link: "/offboarding" });
    await audit(s, "UPDATE", "Separation", id, `Cancelled ${humanize(sep.type).toLowerCase()} of ${fullName(sep.employee)}`);
    refresh();
    return "Separation cancelled";
  });
}

export async function saveExitInterview(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const sep = await ownSeparation(s, reqStr(fd, "id", "Separation"));
    await db.separation.update({ where: { id: sep.id }, data: { exitInterview: optStr(fd, "exitInterview") } });
    await audit(s, "UPDATE", "Separation", sep.id, `Updated exit interview notes for ${fullName(sep.employee)}`);
    refresh();
    return "Exit interview notes saved";
  });
}

// ───────────────────────────── Settlement ─────────────────────────────

async function settlementSeparation(s: Session, id: string) {
  const sep = await ownSeparation(s, id);
  if (sep.status !== "APPROVED") throw new UserError("The settlement is available once the separation is approved.");
  return sep;
}

export async function addSettlementLine(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const sep = await settlementSeparation(s, reqStr(fd, "id", "Separation"));
    if (sep.settledAt) throw new UserError("The settlement is finalized. Reopen it to make changes.");
    const label = reqStr(fd, "label", "Description").slice(0, 120);
    const amount = optNum(fd, "amount");
    if (!amount || amount <= 0) throw new UserError("Please enter an amount greater than zero.");
    const line: SettlementLine = { key: `custom-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, label, detail: optStr(fd, "detail") ?? undefined, kind: str(fd, "kind") === "DEDUCTION" ? "DEDUCTION" : "EARNING", amount: round2(amount), custom: true };
    await db.separation.update({ where: { id: sep.id }, data: { settlement: toJson({ custom: [...customLinesOf(sep.settlement), line] }) } });
    refresh();
    return "Line added";
  });
}

export async function removeSettlementLine(id: string, key: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const sep = await settlementSeparation(s, id);
    if (sep.settledAt) throw new UserError("The settlement is finalized. Reopen it to make changes.");
    await db.separation.update({ where: { id: sep.id }, data: { settlement: toJson({ custom: customLinesOf(sep.settlement).filter((l) => l.key !== key) }) } });
    refresh();
    return "Line removed";
  });
}

export async function finalizeSettlement(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const sep = await settlementSeparation(s, id);
    const data = await computeSettlement(s.companyId, sep, customLinesOf(sep.settlement));
    await db.separation.update({ where: { id: sep.id }, data: { settlement: toJson(data), settledAt: new Date() } });
    await audit(s, "UPDATE", "Separation", sep.id, `Finalized settlement for ${fullName(sep.employee)}: net ${money(data.net, s.company.currency)}`);
    refresh();
    return "Settlement saved";
  });
}

export async function reopenSettlement(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const sep = await settlementSeparation(s, id);
    await db.separation.update({ where: { id: sep.id }, data: { settlement: toJson({ custom: customLinesOf(sep.settlement) }), settledAt: null } });
    await audit(s, "UPDATE", "Separation", sep.id, `Reopened settlement for ${fullName(sep.employee)}`);
    refresh();
    return "Settlement reopened — figures are recalculated live";
  });
}

// ───────────────────────────── Exit ─────────────────────────────

export async function completeExit(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const sep = await ownSeparation(s, reqStr(fd, "id", "Separation"));
    if (sep.status !== "APPROVED") throw new UserError("Only an approved separation can be completed.");
    if (sep.completed) throw new UserError("This exit has already been completed.");
    if (sep.employeeId === s.employeeId) throw new UserError("You cannot complete your own exit — it would disable your login. Ask another admin.");
    const now = today(s.company.timezone);
    if (now < sep.lastWorkingDay && !bool(fd, "confirmEarly")) throw new UserError(`The last working day (${fmtDate(sep.lastWorkingDay)}) has not arrived yet. Tick the confirmation box to complete the exit early.`);
    const status = sep.type === "TERMINATION" ? "TERMINATED" : "RESIGNED";
    await exitEmployee(sep.employeeId, sep.lastWorkingDay, status, s.name, `${humanize(sep.type)}${sep.reason ? `: ${sep.reason.slice(0, 300)}` : ""}`);
    await db.separation.update({ where: { id: sep.id }, data: { completed: true } });
    const name = fullName(sep.employee);
    if (sep.employee.managerId && sep.employee.managerId !== s.employeeId) await notifyEmployees([sep.employee.managerId], { title: `${name} has left the company`, body: `Exit completed — last working day ${fmtDate(sep.lastWorkingDay)}`, link: `/offboarding/${sep.id}` });
    await audit(s, "UPDATE", "Employee", sep.employeeId, `Completed exit of ${name} (${humanize(status)}, last day ${fmtDate(sep.lastWorkingDay)}); login deactivated`);
    refresh();
    revalidatePath("/people");
    return `${name} has been marked as ${humanize(status).toLowerCase()} and their login is deactivated`;
  });
}
