"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requireSession, type Session } from "@/lib/session";
import { canManage, isAdmin } from "@/lib/permissions";
import { audit, notifyAdmins, notifyEmployees } from "@/lib/notify";
import { applyChecklist } from "@/lib/employees";
import { fmtDate, parseDate, today } from "@/lib/dates";
import { fullName } from "@/lib/format";

type TaskType = "ONBOARDING" | "OFFBOARDING";
const taskType = (v: string): TaskType => (v === "OFFBOARDING" ? "OFFBOARDING" : "ONBOARDING");
const refresh = () => { revalidatePath("/onboarding"); revalidatePath("/offboarding", "layout"); };

/** Admins manage every checklist; managers manage the onboarding of their own reporting line. */
async function assertBoardAccess(s: Session, employeeId: string, type: string) {
  if (isAdmin(s)) {
    const e = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId } });
    if (!e) throw new UserError("Employee not found.");
    return e;
  }
  if (type !== "ONBOARDING" || !(await canManage(s, employeeId))) throw new UserError("You do not have permission to do this.");
  const e = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId } });
  if (!e) throw new UserError("Employee not found.");
  return e;
}

/** Turns the "assign to" form value (HR | MANAGER | EMPLOYEE | emp:<id>) into assigneeRole + assigneeId. */
async function resolveAssignee(s: Session, value: string, subject: { id: string; managerId: string | null }) {
  if (value === "EMPLOYEE") return { assigneeRole: "EMPLOYEE", assigneeId: subject.id };
  if (value === "MANAGER") {
    if (!subject.managerId) throw new UserError("This employee has no manager. Assign the task to HR or to a specific person.");
    return { assigneeRole: "MANAGER", assigneeId: subject.managerId };
  }
  if (value.startsWith("emp:")) {
    const id = value.slice(4);
    const e = await db.employee.findFirst({ where: { id, companyId: s.companyId }, select: { id: true } });
    if (!e) throw new UserError("The selected assignee was not found.");
    return { assigneeRole: id === subject.id ? "EMPLOYEE" : id === subject.managerId ? "MANAGER" : "HR", assigneeId: id };
  }
  return { assigneeRole: "HR", assigneeId: null };
}

export async function setTaskStatus(taskId: string, status: "DONE" | "SKIPPED" | "PENDING"): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const t = await db.employeeTask.findFirst({ where: { id: taskId, companyId: s.companyId }, include: { employee: { select: { id: true, firstName: true, lastName: true } } } });
    if (!t) throw new UserError("Task not found.");
    if (!["DONE", "SKIPPED", "PENDING"].includes(status)) throw new UserError("Unknown status.");
    const admin = isAdmin(s);
    const mine = s.employeeId != null && t.assigneeId === s.employeeId;
    const allowed = admin || mine || (t.type === "ONBOARDING" && (await canManage(s, t.employeeId)));
    if (!allowed) throw new UserError("This task is not assigned to you.");
    if (t.status === status) return;
    await db.employeeTask.update({
      where: { id: t.id },
      data: status === "PENDING" ? { status, completedAt: null, completedByName: null } : { status, completedAt: new Date(), completedByName: s.name },
    });
    if (status !== "PENDING" && (t.type === "ONBOARDING" || t.type === "OFFBOARDING")) {
      const left = await db.employeeTask.count({ where: { companyId: s.companyId, employeeId: t.employeeId, type: t.type, status: "PENDING" } });
      if (left === 0) {
        const name = fullName(t.employee);
        const on = t.type === "ONBOARDING";
        await notifyAdmins(s.companyId, {
          title: `${on ? "Onboarding" : "Offboarding"} complete: ${name}`, body: `Every ${on ? "onboarding" : "offboarding"} task has been completed.`,
          link: `/onboarding?tab=${on ? "onboarding" : "offboarding"}&show=all`, type: "SUCCESS",
        });
      }
    }
    refresh();
    return status === "DONE" ? "Task completed" : status === "SKIPPED" ? "Task skipped" : "Task reopened";
  });
}

export async function addTask(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const type = taskType(str(fd, "type"));
    const emp = await assertBoardAccess(s, reqStr(fd, "employeeId", "Employee"), type);
    const title = reqStr(fd, "title", "Title").slice(0, 200);
    const dueRaw = str(fd, "dueDate");
    const dueDate = dueRaw ? parseDate(dueRaw) : null;
    if (dueRaw && !dueDate) throw new UserError("Please enter a valid due date.");
    const who = await resolveAssignee(s, str(fd, "assign") || "HR", emp);
    const t = await db.employeeTask.create({ data: { companyId: s.companyId, employeeId: emp.id, type, title, description: optStr(fd, "description"), dueDate, ...who } });
    const name = fullName(emp);
    const note = { title: `New ${type.toLowerCase()} task: ${title}`, body: `${who.assigneeId === emp.id ? "For you" : `For ${name}`}${dueDate ? ` · due ${fmtDate(dueDate)}` : ""}`, link: "/onboarding", type: "ACTION" as const };
    if (who.assigneeId) { if (who.assigneeId !== s.employeeId) await notifyEmployees([who.assigneeId], note); }
    else await notifyAdmins(s.companyId, note, s.userId);
    await audit(s, "CREATE", "EmployeeTask", t.id, `Added ${type.toLowerCase()} task "${title}" for ${name}`);
    refresh();
    return "Task added";
  });
}

export async function reassignTask(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const t = await db.employeeTask.findFirst({ where: { id: reqStr(fd, "taskId", "Task"), companyId: s.companyId } });
    if (!t) throw new UserError("Task not found.");
    const emp = await assertBoardAccess(s, t.employeeId, t.type);
    const who = await resolveAssignee(s, str(fd, "assign") || "HR", emp);
    const dueRaw = str(fd, "dueDate");
    const dueDate = dueRaw ? parseDate(dueRaw) : null;
    if (dueRaw && !dueDate) throw new UserError("Please enter a valid due date.");
    await db.employeeTask.update({ where: { id: t.id }, data: { ...who, dueDate } });
    if (who.assigneeId && who.assigneeId !== t.assigneeId && who.assigneeId !== s.employeeId) {
      await notifyEmployees([who.assigneeId], { title: `Task assigned to you: ${t.title}`, body: `For ${fullName(emp)}${dueDate ? ` · due ${fmtDate(dueDate)}` : ""}`, link: "/onboarding", type: "ACTION" });
    }
    await audit(s, "UPDATE", "EmployeeTask", t.id, `Reassigned task "${t.title}" (${fullName(emp)})`);
    refresh();
    return "Task updated";
  });
}

export async function deleteTask(taskId: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const t = await db.employeeTask.findFirst({ where: { id: taskId, companyId: s.companyId } });
    if (!t) throw new UserError("Task not found.");
    const emp = await assertBoardAccess(s, t.employeeId, t.type);
    await db.employeeTask.delete({ where: { id: t.id } });
    await audit(s, "DELETE", "EmployeeTask", t.id, `Deleted task "${t.title}" (${fullName(emp)})`);
    refresh();
    return "Task deleted";
  });
}

export async function applyChecklistToEmployee(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const tpl = await db.checklistTemplate.findFirst({ where: { id: reqStr(fd, "templateId", "Checklist"), companyId: s.companyId }, include: { _count: { select: { items: true } } } });
    if (!tpl) throw new UserError("Checklist not found.");
    const type = taskType(tpl.type);
    const emp = await assertBoardAccess(s, reqStr(fd, "employeeId", "Employee"), type);
    if (tpl._count.items === 0) throw new UserError("This checklist has no items yet. Add items in Settings → Checklists.");
    let anchor = emp.joinDate;
    if (type === "OFFBOARDING") {
      const sep = await db.separation.findFirst({ where: { companyId: s.companyId, employeeId: emp.id, status: { in: ["APPROVED", "PENDING"] }, completed: false }, orderBy: { createdAt: "desc" } });
      anchor = sep?.lastWorkingDay ?? emp.exitDate ?? today(s.company.timezone);
    }
    const n = await applyChecklist(s.companyId, emp.id, type, anchor, tpl.id);
    const created = await db.employeeTask.findMany({ where: { companyId: s.companyId, employeeId: emp.id, type, status: "PENDING", assigneeId: { not: null } }, select: { assigneeId: true } });
    await notifyEmployees(created.map((t) => t.assigneeId).filter((id) => id !== s.employeeId), { title: `${type === "ONBOARDING" ? "Onboarding" : "Offboarding"} tasks assigned`, body: `For ${fullName(emp)}`, link: "/onboarding", type: "ACTION" });
    await audit(s, "CREATE", "EmployeeTask", null, `Applied checklist "${tpl.name}" to ${fullName(emp)} (${n} tasks)`);
    refresh();
    return `${n} task${n === 1 ? "" : "s"} added from "${tpl.name}"`;
  });
}
