/** Central employee lifecycle helpers — use these instead of writing db.employee.create directly. */
import bcrypt from "bcryptjs";
import type { EmploymentType, PaymentMode, Role } from "@prisma/client";
import { db } from "./db";
import { addDays, addMonths, today } from "./dates";
import { UserError } from "./action";
import { ensureLeaveBalances, leaveYearOf } from "./leave-balances";
import { appUrl, notifyAdmins, notifyUsers, sendMail } from "./notify";
import { round2 } from "./format";

export interface NewEmployee {
  firstName: string; lastName: string; email: string; joinDate: Date;
  role?: Role; phone?: string | null; personalEmail?: string | null; gender?: string | null; dateOfBirth?: Date | null; cnic?: string | null;
  fatherName?: string | null; maritalStatus?: string | null; bloodGroup?: string | null; address?: string | null; city?: string | null;
  departmentId?: string | null; designationId?: string | null; branchId?: string | null; shiftId?: string | null; managerId?: string | null;
  employmentType?: EmploymentType; workMode?: string; contractEndDate?: Date | null;
  paymentMode?: PaymentMode; bankName?: string | null; accountTitle?: string | null; accountNumber?: string | null; iban?: string | null;
  /** Monthly basic salary; when given an initial salary structure is created (with the company's default allowances). */
  basicSalary?: number | null;
  /** Skip probation (status ACTIVE immediately) */
  confirmed?: boolean;
  /** Set a known password (seed/import); otherwise a temporary one is generated and e-mailed. */
  password?: string;
  code?: string;
  /** Don't send the welcome e-mail / create onboarding tasks (bulk seed) */
  silent?: boolean;
}

export function generatePassword(len = 10): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/** Builds structure lines from the company's active components that have a default value. */
export async function defaultStructureLines(companyId: string, basic: number) {
  const comps = await db.salaryComponent.findMany({ where: { companyId, isActive: true, defaultValue: { gt: 0 } }, orderBy: { sortOrder: "asc" } });
  return comps.map((c) => ({ componentId: c.id, type: c.type, amount: round2(c.calcType === "PERCENT_OF_BASIC" ? (basic * c.defaultValue) / 100 : c.defaultValue) }));
}

/** Replaces the employee's current salary structure with a new one effective from the given date. */
export async function setSalaryStructure(employeeId: string, basic: number, lines: { componentId: string; amount: number }[], effectiveFrom: Date, note?: string | null) {
  const comps = await db.salaryComponent.findMany({ where: { id: { in: lines.map((l) => l.componentId) } }, select: { id: true, type: true } });
  const earn = lines.filter((l) => comps.find((c) => c.id === l.componentId)?.type === "EARNING").reduce((a, l) => a + l.amount, 0);
  await db.salaryStructure.updateMany({ where: { employeeId, isCurrent: true }, data: { isCurrent: false } });
  return db.salaryStructure.create({
    data: { employeeId, effectiveFrom, basic: round2(basic), gross: round2(basic + earn), isCurrent: true, note: note ?? null,
      lines: { create: lines.filter((l) => l.amount > 0).map((l) => ({ componentId: l.componentId, amount: round2(l.amount) })) } },
  });
}

/** Creates onboarding/offboarding tasks for an employee from the company's default checklist template of that type. */
export async function applyChecklist(companyId: string, employeeId: string, type: "ONBOARDING" | "OFFBOARDING", anchor: Date, templateId?: string) {
  const tpl = await db.checklistTemplate.findFirst({
    where: templateId ? { id: templateId, companyId } : { companyId, type, isDefault: true },
    include: { items: { orderBy: { sortOrder: "asc" } } },
  });
  if (!tpl) return 0;
  const emp = await db.employee.findUnique({ where: { id: employeeId }, select: { managerId: true } });
  await db.employeeTask.createMany({
    data: tpl.items.map((i) => ({
      companyId, employeeId, type, title: i.title, description: i.description, assigneeRole: i.assigneeRole,
      assigneeId: i.assigneeRole === "EMPLOYEE" ? employeeId : i.assigneeRole === "MANAGER" ? emp?.managerId ?? null : null,
      dueDate: addDays(anchor, type === "ONBOARDING" ? i.dueInDays : -i.dueInDays),
    })),
  });
  return tpl.items.length;
}

/**
 * Creates the employee + login account and runs every "new hire" automation:
 * employee code, probation dates, leave balances, initial salary structure, onboarding checklist, job history, welcome e-mail.
 */
export async function createEmployee(companyId: string, input: NewEmployee, actorName = "System") {
  const email = input.email.toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new UserError("Please enter a valid work e-mail address.");
  if (await db.user.findUnique({ where: { email } })) throw new UserError(`The e-mail ${email} is already in use.`);

  const company = await db.company.findUnique({ where: { id: companyId }, include: { settings: true, plan: true } });
  if (!company) throw new UserError("Company not found.");
  const settings = company.settings ?? (await db.companySettings.create({ data: { companyId } }));
  if (company.plan) {
    const active = await db.employee.count({ where: { companyId, status: { in: ["ACTIVE", "PROBATION", "NOTICE_PERIOD"] } } });
    if (active >= company.plan.maxEmployees) throw new UserError(`Your ${company.plan.name} plan allows up to ${company.plan.maxEmployees} employees. Please upgrade to add more.`);
  }

  let code = input.code?.trim();
  if (!code) {
    let next = settings.employeeCodeNext;
    do { code = `${settings.employeeCodePrefix}${String(next).padStart(4, "0")}`; next++; }
    while (await db.employee.findFirst({ where: { companyId, code } }));
    await db.companySettings.update({ where: { companyId }, data: { employeeCodeNext: next } });
  } else if (await db.employee.findFirst({ where: { companyId, code } })) throw new UserError(`Employee code ${code} already exists.`);

  const password = input.password ?? generatePassword();
  const name = `${input.firstName} ${input.lastName}`.trim();
  const confirmed = input.confirmed || settings.probationMonths === 0;
  const defaultShift = input.shiftId ? null : await db.shift.findFirst({ where: { companyId, isDefault: true, isActive: true }, select: { id: true } });

  const employee = await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: { email, name, passwordHash: await bcrypt.hash(password, 10), role: input.role ?? "EMPLOYEE", companyId, mustChangePassword: !input.password },
    });
    return tx.employee.create({
      data: {
        companyId, userId: user.id, code: code!, firstName: input.firstName.trim(), lastName: input.lastName.trim(), email,
        personalEmail: input.personalEmail ?? null, phone: input.phone ?? null, gender: input.gender ?? null, dateOfBirth: input.dateOfBirth ?? null,
        cnic: input.cnic ?? null, fatherName: input.fatherName ?? null, maritalStatus: input.maritalStatus ?? null, bloodGroup: input.bloodGroup ?? null,
        address: input.address ?? null, city: input.city ?? null,
        joinDate: input.joinDate, status: confirmed ? "ACTIVE" : "PROBATION",
        probationEndDate: confirmed ? null : addMonths(input.joinDate, settings.probationMonths),
        confirmationDate: confirmed ? input.joinDate : null, contractEndDate: input.contractEndDate ?? null,
        employmentType: input.employmentType ?? "FULL_TIME", workMode: input.workMode ?? "ONSITE",
        departmentId: input.departmentId || null, designationId: input.designationId || null, branchId: input.branchId || null,
        shiftId: input.shiftId || defaultShift?.id || null, managerId: input.managerId || null,
        paymentMode: input.paymentMode ?? "BANK", bankName: input.bankName ?? null, accountTitle: input.accountTitle ?? null,
        accountNumber: input.accountNumber ?? null, iban: input.iban ?? null,
        jobHistory: { create: { type: "JOINED", effectiveDate: input.joinDate, toValue: "Joined the company", createdByName: actorName } },
      },
    });
  }, { timeout: 20000 });

  const now = today(company.timezone);
  await ensureLeaveBalances(companyId, employee.id, leaveYearOf(now, settings.leaveYearStartMonth));
  if (input.basicSalary && input.basicSalary > 0) {
    const lines = await defaultStructureLines(companyId, input.basicSalary);
    await setSalaryStructure(employee.id, input.basicSalary, lines, input.joinDate, "Initial salary");
  }
  if (!input.silent) {
    await applyChecklist(companyId, employee.id, "ONBOARDING", input.joinDate);
    await sendMail({
      to: email, companyId, subject: `Welcome to ${company.name} — your NexHR account`,
      text: `Hi ${input.firstName},\n\nYour ${company.name} HR account is ready.\n\nSign in: ${appUrl("/login")}\nE-mail: ${email}\nTemporary password: ${password}\n\nYou will be asked to set a new password the first time you sign in.`,
    });
    await notifyAdmins(companyId, { title: `New employee added: ${name}`, body: `${code} joins on ${input.joinDate.toISOString().slice(0, 10)}`, link: `/people/${employee.id}`, type: "INFO" });
    if (input.managerId) {
      const mgr = await db.employee.findUnique({ where: { id: input.managerId }, select: { userId: true } });
      await notifyUsers([mgr?.userId], { title: `${name} is joining your team`, link: `/people/${employee.id}` });
    }
  }
  return { employee, password, tempPassword: input.password ? null : password };
}

/** Marks an employee as exited: status, exit date, login disabled, history entry. */
export async function exitEmployee(employeeId: string, exitDate: Date, status: "RESIGNED" | "TERMINATED", actorName = "System", note?: string) {
  const e = await db.employee.update({ where: { id: employeeId }, data: { status, exitDate } });
  if (e.userId) await db.user.update({ where: { id: e.userId }, data: { isActive: false } });
  await db.jobHistory.create({ data: { employeeId, type: "EXIT", effectiveDate: exitDate, toValue: status === "RESIGNED" ? "Resigned" : "Terminated", note: note ?? null, createdByName: actorName } });
  return e;
}
