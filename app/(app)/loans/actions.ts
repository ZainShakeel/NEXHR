"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, numOf, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requireSession } from "@/lib/session";
import { assertAdmin, isAdmin, myEmployeeId } from "@/lib/permissions";
import { audit, notifyAdmins, notifyEmployees } from "@/lib/notify";
import { fullName, money, round2 } from "@/lib/format";
import { MAX_INSTALLMENTS, ON_PAYROLL, currentYm, parseYm, ymIndex, ymLabel } from "@/lib/loans";

const typeLabel = (t: string) => (t === "ADVANCE" ? "salary advance" : "loan");

/** Reads and validates amount / instalments / start month from a form. */
function readTerms(fd: FormData, tz: string, opts: { allowPastMonths: number }) {
  const type = str(fd, "type") === "ADVANCE" ? "ADVANCE" : "LOAN";
  const amountRaw = str(fd, "amount").replace(/,/g, "");
  if (amountRaw === "" || isNaN(Number(amountRaw))) throw new UserError("Enter a valid amount.");
  const amount = round2(Number(amountRaw));
  if (!(amount > 0)) throw new UserError("The amount must be greater than zero.");
  if (amount > 1_000_000_000) throw new UserError("The amount is too large.");
  const instRaw = str(fd, "installments");
  const installments = instRaw === "" ? 1 : Number(instRaw);
  if (!Number.isInteger(installments) || installments < 1 || installments > MAX_INSTALLMENTS)
    throw new UserError(`Instalments must be a whole number between 1 and ${MAX_INSTALLMENTS}.`);
  const installmentAmount = round2(amount / installments);
  if (!(installmentAmount > 0)) throw new UserError("The amount is too small for that many instalments.");
  const start = parseYm(str(fd, "start"));
  if (!start) throw new UserError("Choose the month in which deductions should start.");
  const now = currentYm(tz);
  const diff = ymIndex(start.year, start.month) - ymIndex(now.year, now.month);
  if (diff < -opts.allowPastMonths) throw new UserError(opts.allowPastMonths ? "The start month is too far in the past." : "The start month cannot be in the past.");
  if (diff > 24) throw new UserError("The start month cannot be more than two years away.");
  return { type, amount, installments, installmentAmount, startMonth: start.month, startYear: start.year };
}

/** Employee: request a loan or salary advance. */
export async function requestLoan(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const employeeId = myEmployeeId(s);
    const terms = readTerms(fd, s.company.timezone, { allowPastMonths: 0 });
    const reason = reqStr(fd, "reason", "Reason");
    const pending = await db.loan.count({ where: { companyId: s.companyId, employeeId, status: "PENDING" } });
    if (pending > 0) throw new UserError("You already have a request awaiting approval. Wait for a decision or withdraw it first.");
    const loan = await db.loan.create({ data: { companyId: s.companyId, employeeId, ...terms, balance: terms.amount, reason, status: "PENDING" } });
    await notifyAdmins(s.companyId, {
      title: `${s.name} requested a ${typeLabel(terms.type)}`,
      body: `${money(terms.amount, s.company.currency)} in ${terms.installments} instalment${terms.installments === 1 ? "" : "s"} from ${ymLabel(terms.startYear, terms.startMonth)}`,
      link: "/loans?tab=requests", type: "ACTION",
    }, s.userId);
    await audit(s, "CREATE", "Loan", loan.id, `Requested a ${typeLabel(terms.type)} of ${money(terms.amount, s.company.currency)}`);
    revalidatePath("/loans");
    return "Request submitted for approval";
  });
}

/** Admin: approve a pending request, optionally adjusting the terms. */
export async function approveLoan(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const loan = await db.loan.findFirst({ where: { id, companyId: s.companyId }, include: { employee: { select: { firstName: true, lastName: true } } } });
    if (!loan) throw new UserError("Request not found.");
    if (loan.status !== "PENDING") throw new UserError("This request has already been decided.");
    const terms = readTerms(fd, s.company.timezone, { allowPastMonths: 12 });
    const note = optStr(fd, "note");
    const done = await db.loan.updateMany({
      where: { id, companyId: s.companyId, status: "PENDING" },
      data: {
        amount: terms.amount, installments: terms.installments, installmentAmount: terms.installmentAmount,
        startMonth: terms.startMonth, startYear: terms.startYear, balance: terms.amount,
        status: "ACTIVE", decidedByName: s.name, decidedAt: new Date(), decisionNote: note,
      },
    });
    if (!done.count) throw new UserError("This request has already been decided.");
    const cur = s.company.currency;
    const changed = terms.amount !== loan.amount || terms.installments !== loan.installments || terms.startMonth !== loan.startMonth || terms.startYear !== loan.startYear;
    await notifyEmployees([loan.employeeId], {
      title: `Your ${typeLabel(loan.type)} was approved`,
      body: `${money(terms.amount, cur)}, ${terms.installments} x ${money(terms.installmentAmount, cur)} deducted from ${ymLabel(terms.startYear, terms.startMonth)}${changed ? " (terms adjusted)" : ""}`,
      link: "/loans?tab=mine", type: "SUCCESS",
    });
    await audit(s, "APPROVE", "Loan", id, `Approved ${typeLabel(loan.type)} of ${money(terms.amount, cur)} for ${fullName(loan.employee)}`);
    revalidatePath("/loans");
    return "Approved";
  });
}

/** Admin: reject a pending request with a note. */
export async function rejectLoan(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const note = reqStr(fd, "note", "A note for the employee");
    const loan = await db.loan.findFirst({ where: { id, companyId: s.companyId }, include: { employee: { select: { firstName: true, lastName: true } } } });
    if (!loan) throw new UserError("Request not found.");
    const done = await db.loan.updateMany({
      where: { id, companyId: s.companyId, status: "PENDING" },
      data: { status: "REJECTED", decidedByName: s.name, decidedAt: new Date(), decisionNote: note },
    });
    if (!done.count) throw new UserError("This request has already been decided.");
    await notifyEmployees([loan.employeeId], { title: `Your ${typeLabel(loan.type)} request was rejected`, body: note, link: "/loans?tab=mine", type: "WARNING" });
    await audit(s, "REJECT", "Loan", id, `Rejected ${typeLabel(loan.type)} request of ${fullName(loan.employee)}`);
    revalidatePath("/loans");
    return "Request rejected";
  });
}

/** Admin: create a loan for an employee that is active immediately. */
export async function createLoan(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const employeeId = reqStr(fd, "employeeId", "Employee");
    const emp = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId, status: { in: [...ON_PAYROLL] } }, select: { id: true, firstName: true, lastName: true } });
    if (!emp) throw new UserError("Choose an active employee.");
    const terms = readTerms(fd, s.company.timezone, { allowPastMonths: 12 });
    const reason = optStr(fd, "reason");
    const loan = await db.loan.create({
      data: { companyId: s.companyId, employeeId, ...terms, balance: terms.amount, reason, status: "ACTIVE", decidedByName: s.name, decidedAt: new Date() },
    });
    const cur = s.company.currency;
    await notifyEmployees([employeeId], {
      title: `A ${typeLabel(terms.type)} was added to your account`,
      body: `${money(terms.amount, cur)}, ${terms.installments} x ${money(terms.installmentAmount, cur)} deducted from ${ymLabel(terms.startYear, terms.startMonth)}`,
      link: "/loans?tab=mine",
    });
    await audit(s, "CREATE", "Loan", loan.id, `Created ${typeLabel(terms.type)} of ${money(terms.amount, cur)} for ${fullName(emp)}`);
    revalidatePath("/loans");
    return "Loan created";
  });
}

/** Admin: record a repayment made outside payroll (cash, bank transfer …). */
export async function recordRepayment(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const amount = round2(numOf(fd, "amount"));
    if (!(amount > 0)) throw new UserError("Enter a repayment amount greater than zero.");
    const note = optStr(fd, "note");
    const now = currentYm(s.company.timezone);
    const cur = s.company.currency;
    const result = await db.$transaction(async (tx) => {
      const loan = await tx.loan.findFirst({ where: { id, companyId: s.companyId }, include: { employee: { select: { firstName: true, lastName: true } } } });
      if (!loan) throw new UserError("Loan not found.");
      if (loan.status !== "ACTIVE") throw new UserError("Repayments can only be recorded against an active loan.");
      if (amount > round2(loan.balance)) throw new UserError(`The repayment cannot exceed the outstanding balance of ${money(loan.balance, cur)}.`);
      const balance = round2(loan.balance - amount);
      const closed = balance <= 0;
      // Guard on the balance we read so a concurrent repayment cannot be applied twice.
      const done = await tx.loan.updateMany({ where: { id, status: "ACTIVE", balance: loan.balance }, data: { balance: closed ? 0 : balance, status: closed ? "CLOSED" : "ACTIVE" } });
      if (!done.count) throw new UserError("This loan was just updated by someone else. Please try again.");
      await tx.loanRepayment.create({ data: { loanId: id, amount, month: now.month, year: now.year, method: "MANUAL", note } });
      return { loan, balance: closed ? 0 : balance, closed };
    });
    await notifyEmployees([result.loan.employeeId], {
      title: result.closed ? `Your ${typeLabel(result.loan.type)} is fully repaid` : `Repayment of ${money(amount, cur)} recorded`,
      body: result.closed ? `A final repayment of ${money(amount, cur)} was recorded.` : `Remaining balance: ${money(result.balance, cur)}`,
      link: "/loans?tab=mine", type: result.closed ? "SUCCESS" : "INFO",
    });
    await audit(s, "UPDATE", "Loan", id, `Recorded manual repayment of ${money(amount, cur)} for ${fullName(result.loan.employee)}${result.closed ? " (loan closed)" : ""}`);
    revalidatePath("/loans");
    return result.closed ? "Repayment recorded - loan closed" : "Repayment recorded";
  });
}

/** Admin: cancel a pending/active loan with no repayments. Employee: withdraw their own pending request. */
export async function cancelLoan(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const loan = await db.loan.findFirst({ where: { id, companyId: s.companyId }, include: { employee: { select: { firstName: true, lastName: true } }, _count: { select: { repayments: true } } } });
    if (!loan) throw new UserError("Loan not found.");
    const own = !!s.employeeId && loan.employeeId === s.employeeId;
    if (!isAdmin(s)) {
      if (!own) throw new UserError("You do not have permission to do this.");
      if (loan.status !== "PENDING") throw new UserError("Only a request that is still pending can be withdrawn.");
    }
    if (loan.status !== "PENDING" && loan.status !== "ACTIVE") throw new UserError("Only pending or active loans can be cancelled.");
    if (loan._count.repayments > 0) throw new UserError("This loan already has repayments and cannot be cancelled. Record a manual repayment to settle it instead.");
    const byAdmin = isAdmin(s) && !(own && loan.status === "PENDING");
    const done = await db.loan.updateMany({
      where: { id, companyId: s.companyId, status: loan.status, repayments: { none: {} } },
      data: { status: "CANCELLED", ...(byAdmin ? { decidedByName: s.name, decidedAt: new Date(), decisionNote: "Cancelled by HR" } : {}) },
    });
    if (!done.count) throw new UserError("This loan was just updated by someone else. Please try again.");
    if (byAdmin && !own) await notifyEmployees([loan.employeeId], { title: `Your ${typeLabel(loan.type)} was cancelled`, body: "Contact HR if you have any questions.", link: "/loans?tab=mine", type: "WARNING" });
    await audit(s, "CANCEL", "Loan", id, byAdmin ? `Cancelled ${typeLabel(loan.type)} of ${fullName(loan.employee)}` : `Withdrew own ${typeLabel(loan.type)} request`);
    revalidatePath("/loans");
    return byAdmin ? "Loan cancelled" : "Request withdrawn";
  });
}
