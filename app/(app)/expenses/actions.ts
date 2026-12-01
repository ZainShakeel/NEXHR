"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, bool, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requireSession, type Session } from "@/lib/session";
import { assertAdmin, getTeamIds, isAdmin, myEmployeeId } from "@/lib/permissions";
import { audit, notifyApprovers, notifyEmployees } from "@/lib/notify";
import { parseDate, today } from "@/lib/dates";
import { saveUpload } from "@/lib/files";
import { fullName, money, round2 } from "@/lib/format";
import { RECEIPT_TYPES } from "@/lib/expenses";

function readAmount(fd: FormData, key: string, label: string): number {
  const raw = str(fd, key).replace(/,/g, "");
  if (raw === "" || isNaN(Number(raw))) throw new UserError(`Enter a valid ${label}.`);
  return round2(Number(raw));
}

/** Employee: submit a new expense claim. */
export async function submitClaim(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const employeeId = myEmployeeId(s);
    const cur = s.company.currency;
    const categoryId = reqStr(fd, "categoryId", "Category");
    const title = reqStr(fd, "title", "Title");
    const amount = readAmount(fd, "amount", "amount");
    if (!(amount > 0)) throw new UserError("The amount must be greater than zero.");
    const expenseDate = parseDate(str(fd, "expenseDate"));
    if (!expenseDate) throw new UserError("Enter the date of the expense.");
    if (expenseDate.getTime() > today(s.company.timezone).getTime()) throw new UserError("The expense date cannot be in the future.");
    const category = await db.expenseCategory.findFirst({ where: { id: categoryId, companyId: s.companyId, isActive: true } });
    if (!category) throw new UserError("Choose a valid expense category.");
    if (category.maxAmount != null && amount > category.maxAmount)
      throw new UserError(`${category.name} claims are limited to ${money(category.maxAmount, cur)} per claim.`);
    const fileId = await saveUpload(s, fd.get("file"), { ownerEmployeeId: employeeId, accept: RECEIPT_TYPES });
    const claim = await db.expenseClaim.create({
      data: { companyId: s.companyId, employeeId, categoryId, title, amount, expenseDate, description: optStr(fd, "description"), fileId, viaPayroll: bool(fd, "viaPayroll") },
    });
    await notifyApprovers(s.companyId, employeeId, {
      title: `${s.name} submitted an expense claim`, body: `${title} · ${money(amount, cur)} (${category.name})`, link: "/expenses?tab=approvals", type: "ACTION",
    });
    await audit(s, "CREATE", "ExpenseClaim", claim.id, `Submitted expense claim "${title}" for ${money(amount, cur)}`);
    revalidatePath("/expenses");
    return "Claim submitted for approval";
  });
}

/** Employee: cancel their own claim while it is still pending. */
export async function cancelClaim(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const employeeId = myEmployeeId(s);
    const done = await db.expenseClaim.updateMany({ where: { id, companyId: s.companyId, employeeId, status: "PENDING" }, data: { status: "CANCELLED" } });
    if (!done.count) throw new UserError("Only your own pending claims can be cancelled.");
    await audit(s, "CANCEL", "ExpenseClaim", id, "Cancelled own expense claim");
    revalidatePath("/expenses");
    return "Claim cancelled";
  });
}

/** Loads a pending claim the session user is allowed to decide (admin: any; manager: reporting line, never their own). */
async function loadDecidable(s: Session, id: string) {
  const claim = await db.expenseClaim.findFirst({ where: { id, companyId: s.companyId }, include: { employee: { select: { firstName: true, lastName: true } } } });
  if (!claim) throw new UserError("Claim not found.");
  if (!isAdmin(s)) {
    if (claim.employeeId === s.employeeId) throw new UserError("You cannot decide your own claim.");
    if (!(await getTeamIds(s)).includes(claim.employeeId)) throw new UserError("You do not have permission to do this.");
  }
  if (claim.status !== "PENDING") throw new UserError("This claim has already been decided.");
  return claim;
}

export async function approveClaim(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const claim = await loadDecidable(s, id);
    const done = await db.expenseClaim.updateMany({
      where: { id, companyId: s.companyId, status: "PENDING" },
      data: { status: "APPROVED", decidedByName: s.name, decidedAt: new Date(), decisionNote: null },
    });
    if (!done.count) throw new UserError("This claim has already been decided.");
    const cur = s.company.currency;
    await notifyEmployees([claim.employeeId], {
      title: "Your expense claim was approved",
      body: `${claim.title} · ${money(claim.amount, cur)} — ${claim.viaPayroll ? "it will be paid with your next salary" : "HR will reimburse you directly"}`,
      link: "/expenses?tab=mine", type: "SUCCESS",
    });
    await audit(s, "APPROVE", "ExpenseClaim", id, `Approved expense claim "${claim.title}" (${money(claim.amount, cur)}) of ${fullName(claim.employee)}`);
    revalidatePath("/expenses");
    return "Claim approved";
  });
}

export async function rejectClaim(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const id = str(fd, "id");
    const note = reqStr(fd, "note", "A note for the employee");
    const claim = await loadDecidable(s, id);
    const done = await db.expenseClaim.updateMany({
      where: { id, companyId: s.companyId, status: "PENDING" },
      data: { status: "REJECTED", decidedByName: s.name, decidedAt: new Date(), decisionNote: note },
    });
    if (!done.count) throw new UserError("This claim has already been decided.");
    await notifyEmployees([claim.employeeId], { title: "Your expense claim was rejected", body: `${claim.title}: ${note}`, link: "/expenses?tab=mine", type: "WARNING" });
    await audit(s, "REJECT", "ExpenseClaim", id, `Rejected expense claim "${claim.title}" of ${fullName(claim.employee)}`);
    revalidatePath("/expenses");
    return "Claim rejected";
  });
}

/** Admin: mark an approved claim that is not paid through payroll as reimbursed. */
export async function markReimbursed(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const claim = await db.expenseClaim.findFirst({ where: { id, companyId: s.companyId }, include: { employee: { select: { firstName: true, lastName: true } } } });
    if (!claim) throw new UserError("Claim not found.");
    if (claim.status !== "APPROVED") throw new UserError("Only approved claims can be marked as reimbursed.");
    if (claim.viaPayroll || claim.payslipId) throw new UserError("This claim is reimbursed through payroll and will be settled with the employee's salary.");
    const done = await db.expenseClaim.updateMany({
      where: { id, companyId: s.companyId, status: "APPROVED", viaPayroll: false, payslipId: null },
      data: { status: "REIMBURSED", reimbursedAt: new Date() },
    });
    if (!done.count) throw new UserError("This claim was just updated by someone else. Please try again.");
    const cur = s.company.currency;
    await notifyEmployees([claim.employeeId], { title: "Your expense claim was reimbursed", body: `${claim.title} · ${money(claim.amount, cur)}`, link: "/expenses?tab=mine", type: "SUCCESS" });
    await audit(s, "UPDATE", "ExpenseClaim", id, `Marked expense claim "${claim.title}" (${money(claim.amount, cur)}) of ${fullName(claim.employee)} as reimbursed`);
    revalidatePath("/expenses");
    return "Marked as reimbursed";
  });
}

// ── Categories (admin) ──
export async function saveCategory(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const name = reqStr(fd, "name", "Name");
    const maxAmount = str(fd, "maxAmount") === "" ? null : readAmount(fd, "maxAmount", "maximum amount");
    if (maxAmount != null && !(maxAmount > 0)) throw new UserError("The maximum amount must be greater than zero (leave it empty for no limit).");
    const isActive = bool(fd, "isActive");
    const clash = await db.expenseCategory.findFirst({ where: { companyId: s.companyId, name: { equals: name, mode: "insensitive" }, NOT: id ? { id } : undefined }, select: { id: true } });
    if (clash) throw new UserError(`A category named "${name}" already exists.`);
    if (id) {
      const existing = await db.expenseCategory.findFirst({ where: { id, companyId: s.companyId } });
      if (!existing) throw new UserError("Category not found.");
      await db.expenseCategory.update({ where: { id }, data: { name, maxAmount, isActive } });
    } else await db.expenseCategory.create({ data: { companyId: s.companyId, name, maxAmount, isActive } });
    await audit(s, id ? "UPDATE" : "CREATE", "ExpenseCategory", id || null, `Saved expense category ${name}`);
    revalidatePath("/expenses");
    return "Category saved";
  });
}

export async function deleteCategory(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const cat = await db.expenseCategory.findFirst({ where: { id, companyId: s.companyId }, include: { _count: { select: { claims: true } } } });
    if (!cat) throw new UserError("Category not found.");
    if (cat._count.claims > 0) throw new UserError(`"${cat.name}" is used by ${cat._count.claims} claim${cat._count.claims === 1 ? "" : "s"} and cannot be deleted. Make it inactive instead.`);
    await db.expenseCategory.deleteMany({ where: { id, companyId: s.companyId } });
    await audit(s, "DELETE", "ExpenseCategory", id, `Deleted expense category ${cat.name}`);
    revalidatePath("/expenses");
    return "Category deleted";
  });
}
