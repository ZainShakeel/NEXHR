"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { act, bool, numOf, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit, notifyEmployees } from "@/lib/notify";
import { fmtDate, monthName, monthRange, parseDate } from "@/lib/dates";
import { fullName, money, round2 } from "@/lib/format";
import { setSalaryStructure } from "@/lib/employees";
import { approvePayroll, deletePayrollRun, generatePayroll, markPayrollPaid } from "@/lib/payroll/engine";

const period = (r: { month: number; year: number }) => `${monthName(r.month)} ${r.year}`;

async function ownRun(companyId: string, id: string) {
  const run = await db.payrollRun.findFirst({ where: { id, companyId } });
  if (!run) throw new UserError("Payroll run not found.");
  return run;
}
function readPeriod(fd: FormData) {
  const month = numOf(fd, "month"), year = numOf(fd, "year");
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000 || year > 2100) throw new UserError("Please choose a valid month and year.");
  return { month, year };
}

// ───────────── Payroll runs ─────────────

export async function runPayroll(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const { month, year } = readPeriod(fd);
    const run = await generatePayroll(s.companyId, year, month, s.name);
    await audit(s, "CREATE", "PayrollRun", run.id, `Generated draft payroll for ${period(run)} (${run.employeeCount} employees, net ${money(run.totalNet, s.company.currency)})`);
    revalidatePath("/payroll");
    redirect(`/payroll/runs/${run.id}`);
  });
}

export async function recalculateRun(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const run = await ownRun(s.companyId, id);
    const fresh = await generatePayroll(s.companyId, run.year, run.month, s.name);
    await audit(s, "UPDATE", "PayrollRun", id, `Recalculated payroll for ${period(run)} (net ${money(fresh.totalNet, s.company.currency)})`);
    revalidatePath("/payroll");
    revalidatePath(`/payroll/runs/${id}`);
    return `Payroll recalculated for ${fresh.employeeCount} employees`;
  });
}

export async function approveRun(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const run = await ownRun(s.companyId, id);
    await approvePayroll(id, s.name);
    await audit(s, "APPROVE", "PayrollRun", id, `Approved payroll for ${period(run)} (net ${money(run.totalNet, s.company.currency)})`);
    revalidatePath("/payroll");
    revalidatePath(`/payroll/runs/${id}`);
    return "Payroll approved. Payslips are now visible to employees.";
  });
}

export async function reopenRun(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const run = await ownRun(s.companyId, id);
    if (run.status === "PAID") throw new UserError("A paid payroll cannot be reopened.");
    const done = await db.payrollRun.updateMany({ where: { id, companyId: s.companyId, status: "APPROVED" }, data: { status: "DRAFT", approvedByName: null, approvedAt: null } });
    if (done.count === 0) throw new UserError("Only an approved payroll can be reopened.");
    await audit(s, "UPDATE", "PayrollRun", id, `Reopened payroll for ${period(run)} as draft`);
    revalidatePath("/payroll");
    revalidatePath(`/payroll/runs/${id}`);
    return "Payroll reopened as a draft";
  });
}

export async function markRunPaid(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const run = await ownRun(s.companyId, id);
    await markPayrollPaid(id, s.name);
    await audit(s, "UPDATE", "PayrollRun", id, `Marked payroll for ${period(run)} as paid (net ${money(run.totalNet, s.company.currency)})`);
    revalidatePath("/payroll");
    revalidatePath(`/payroll/runs/${id}`);
    revalidatePath("/loans");
    revalidatePath("/expenses");
    return "Payroll marked as paid. Employees have been notified.";
  });
}

export async function deleteRun(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const run = await ownRun(s.companyId, id);
    await deletePayrollRun(id);
    await audit(s, "DELETE", "PayrollRun", id, `Deleted draft payroll for ${period(run)}`);
    revalidatePath("/payroll");
    return `Draft payroll for ${period(run)} deleted`;
  });
}

// ───────────── Salaries ─────────────

export async function saveSalary(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const employeeId = reqStr(fd, "employeeId", "Employee");
    const emp = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId } });
    if (!emp) throw new UserError("Employee not found.");
    const basic = round2(numOf(fd, "basic"));
    if (!(basic > 0)) throw new UserError("Basic salary must be greater than zero.");
    const effectiveFrom = parseDate(fd.get("effectiveFrom"));
    if (!effectiveFrom) throw new UserError("Effective-from date is required.");
    if (effectiveFrom < emp.joinDate) throw new UserError(`The effective date cannot be before the joining date (${fmtDate(emp.joinDate)}).`);

    const components = await db.salaryComponent.findMany({ where: { companyId: s.companyId, isActive: true } });
    const lines: { componentId: string; amount: number }[] = [];
    for (const c of components) {
      const raw = str(fd, `comp_${c.id}`);
      if (raw === "") continue;
      const amount = round2(Number(raw.replace(/,/g, "")));
      if (isNaN(amount) || amount < 0) throw new UserError(`${c.name} must be a positive amount.`);
      if (amount > 0) lines.push({ componentId: c.id, amount });
    }
    const previous = await db.salaryStructure.findFirst({ where: { employeeId, isCurrent: true }, orderBy: { effectiveFrom: "desc" } });
    const created = await setSalaryStructure(employeeId, basic, lines, effectiveFrom, optStr(fd, "note"));

    const cur = s.company.currency;
    await db.jobHistory.create({
      data: {
        employeeId, type: "SALARY_REVISION", effectiveDate: effectiveFrom, fromValue: previous ? money(previous.gross, cur) : null, toValue: money(created.gross, cur),
        note: optStr(fd, "note") ?? (previous ? "Salary revised" : "Initial salary"), createdByName: s.name,
      },
    });
    await notifyEmployees([employeeId], {
      title: previous ? "Your salary has been revised" : "Your salary structure has been set",
      body: `Monthly gross ${money(created.gross, cur)}, effective ${fmtDate(effectiveFrom)}.`, link: "/payroll", type: "INFO",
    });
    await audit(s, previous ? "UPDATE" : "CREATE", "SalaryStructure", created.id, `${previous ? "Revised" : "Set"} salary of ${fullName(emp)} (${emp.code}): ${previous ? `${money(previous.gross, cur)} → ` : ""}${money(created.gross, cur)} gross from ${fmtDate(effectiveFrom)}`);
    revalidatePath("/payroll");
    return `Salary saved for ${fullName(emp)}`;
  });
}

// ───────────── Adjustments ─────────────

async function assertPeriodOpen(companyId: string, month: number, year: number) {
  const run = await db.payrollRun.findUnique({ where: { companyId_month_year: { companyId, month, year } }, select: { status: true } });
  if (run && run.status !== "DRAFT") {
    throw new UserError(`Payroll for ${monthName(month)} ${year} is already ${run.status === "PAID" ? "paid" : "approved"}. ${run.status === "PAID" ? "Add the adjustment to a later month." : "Reopen it as a draft or use a later month."}`);
  }
  return run;
}
function readAdjustment(fd: FormData) {
  const type = str(fd, "type") === "DEDUCTION" ? ("DEDUCTION" as const) : ("EARNING" as const);
  const name = reqStr(fd, "name", "Name");
  if (name.length > 60) throw new UserError("Please keep the name under 60 characters.");
  return { type, name, taxable: type === "EARNING" ? bool(fd, "taxable") : false, note: optStr(fd, "note") };
}

export async function saveAdjustment(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const { month, year } = readPeriod(fd);
    const base = readAdjustment(fd);
    const amount = round2(numOf(fd, "amount"));
    if (!(amount > 0)) throw new UserError("Amount must be greater than zero.");
    const employeeId = reqStr(fd, "employeeId", "Employee");
    const emp = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId } });
    if (!emp) throw new UserError("Employee not found.");
    const draft = await assertPeriodOpen(s.companyId, month, year);

    const id = str(fd, "id");
    if (id) {
      const existing = await db.payrollAdjustment.findFirst({ where: { id, companyId: s.companyId }, include: { payslip: { select: { run: { select: { status: true } } } } } });
      if (!existing) throw new UserError("Adjustment not found.");
      if (existing.payslip && existing.payslip.run.status !== "DRAFT") throw new UserError("This adjustment is part of an approved payroll and can no longer be changed.");
      await db.payrollAdjustment.update({ where: { id }, data: { ...base, amount, employeeId, month, year, payslipId: existing.month === month && existing.year === year && existing.employeeId === employeeId ? existing.payslipId : null } });
    } else {
      await db.payrollAdjustment.create({ data: { ...base, amount, companyId: s.companyId, employeeId, month, year, createdByName: s.name } });
    }
    await audit(s, id ? "UPDATE" : "CREATE", "PayrollAdjustment", id || null, `${id ? "Updated" : "Added"} ${base.type.toLowerCase()} "${base.name}" of ${money(amount, s.company.currency)} for ${fullName(emp)} (${monthName(month)} ${year})`);
    revalidatePath("/payroll");
    return draft ? "Saved. Recalculate the draft payroll to apply it." : "Adjustment saved";
  });
}

export async function deleteAdjustment(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const existing = await db.payrollAdjustment.findFirst({ where: { id, companyId: s.companyId }, include: { payslip: { select: { run: { select: { status: true } } } }, employee: { select: { firstName: true, lastName: true } } } });
    if (!existing) throw new UserError("Adjustment not found.");
    if (existing.payslip && existing.payslip.run.status !== "DRAFT") throw new UserError("This adjustment is part of an approved payroll and cannot be deleted.");
    await db.payrollAdjustment.delete({ where: { id } });
    await audit(s, "DELETE", "PayrollAdjustment", id, `Deleted ${existing.type.toLowerCase()} "${existing.name}" for ${fullName(existing.employee)} (${monthName(existing.month)} ${existing.year})`);
    revalidatePath("/payroll");
    return existing.payslip ? "Deleted. Recalculate the draft payroll to apply it." : "Adjustment deleted";
  });
}

export async function bulkAdjustment(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const { month, year } = readPeriod(fd);
    const base = readAdjustment(fd);
    const mode = str(fd, "mode") === "PERCENT" ? "PERCENT" : "FIXED";
    const value = numOf(fd, "value");
    if (!(value > 0)) throw new UserError(mode === "PERCENT" ? "Percentage must be greater than zero." : "Amount must be greater than zero.");
    if (mode === "PERCENT" && value > 1000) throw new UserError("Percentage of basic looks too high.");
    const draft = await assertPeriodOpen(s.companyId, month, year);

    const scope = str(fd, "departmentId");
    let deptName = "all employees";
    if (scope) {
      const dept = await db.department.findFirst({ where: { id: scope, companyId: s.companyId } });
      if (!dept) throw new UserError("Department not found.");
      deptName = `the ${dept.name} department`;
    }
    const { start, end } = monthRange(year, month);
    const employees = await db.employee.findMany({
      where: { companyId: s.companyId, ...(scope ? { departmentId: scope } : {}), joinDate: { lte: end }, OR: [{ exitDate: null }, { exitDate: { gte: start } }] },
      select: { id: true },
    });
    if (employees.length === 0) throw new UserError("No employees match this selection for the chosen month.");

    let rows: { employeeId: string; amount: number }[];
    let skipped = 0;
    if (mode === "PERCENT") {
      const structures = await db.salaryStructure.findMany({
        where: { employeeId: { in: employees.map((e) => e.id) }, effectiveFrom: { lte: end } },
        orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }], select: { employeeId: true, basic: true },
      });
      const basicOf = new Map<string, number>();
      for (const st of structures) if (!basicOf.has(st.employeeId)) basicOf.set(st.employeeId, st.basic);
      rows = employees.filter((e) => basicOf.has(e.id)).map((e) => ({ employeeId: e.id, amount: round2((basicOf.get(e.id)! * value) / 100) })).filter((r) => r.amount > 0);
      skipped = employees.length - rows.length;
      if (rows.length === 0) throw new UserError("None of the selected employees has a salary structure, so a percentage of basic cannot be calculated.");
    } else rows = employees.map((e) => ({ employeeId: e.id, amount: round2(value) }));

    await db.payrollAdjustment.createMany({ data: rows.map((r) => ({ ...base, ...r, companyId: s.companyId, month, year, createdByName: s.name })) });
    await audit(s, "CREATE", "PayrollAdjustment", null, `Bulk ${base.type.toLowerCase()} "${base.name}" (${mode === "PERCENT" ? `${value}% of basic` : money(value, s.company.currency)}) added for ${rows.length} employees in ${deptName} (${monthName(month)} ${year})`);
    revalidatePath("/payroll");
    return `Added for ${rows.length} employee${rows.length === 1 ? "" : "s"}${skipped ? ` (${skipped} without a salary structure skipped)` : ""}.${draft ? " Recalculate the draft payroll to apply it." : ""}`;
  });
}
