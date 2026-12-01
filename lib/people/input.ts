/** Server-only FormData readers / validators shared by the People actions. */
import type { EmploymentType, PaymentMode, Role } from "@prisma/client";
import { db } from "@/lib/db";
import { optStr, reqStr, str, UserError } from "@/lib/action";
import { parseDate, today, ymd } from "@/lib/dates";
import type { NewEmployee } from "@/lib/employees";
import { ACCESS_ROLES, BLOOD_GROUPS, EMPLOYMENT_TYPES, GENDERS, MARITAL_STATUSES, PAYMENT_MODES, WORK_MODES } from "./constants";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Strict "YYYY-MM-DD" -> date-only (rejects impossible dates such as 2026-02-31). */
export function strictDate(value: string): Date | null {
  const v = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = parseDate(v);
  return d && ymd(d) === v ? d : null;
}
export function optDate(fd: FormData, key: string, label: string): Date | null {
  const v = str(fd, key);
  if (!v) return null;
  const d = strictDate(v);
  if (!d) throw new UserError(`${label} is not a valid date.`);
  return d;
}
export function reqDate(fd: FormData, key: string, label: string): Date {
  const d = optDate(fd, key, label);
  if (!d) throw new UserError(`${label} is required.`);
  return d;
}
export function checkEmail(value: string, label: string): string {
  const v = value.trim().toLowerCase();
  if (!EMAIL_RE.test(v)) throw new UserError(`${label} is not a valid e-mail address.`);
  return v;
}
/** 13-digit Pakistani CNIC -> "12345-1234567-1". */
export function normalizeCnic(value: string | null): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 13) throw new UserError("CNIC must have 13 digits, e.g. 35202-1234567-1.");
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}
export function checkPhone(value: string | null, label = "Phone"): string | null {
  if (!value) return null;
  if (!/^\+?[\d\s()-]{7,20}$/.test(value)) throw new UserError(`${label} does not look like a valid phone number.`);
  return value;
}
function oneOf(value: string | null, list: readonly string[], label: string): string | null {
  if (!value) return null;
  const hit = list.find((x) => x.toLowerCase() === value.toLowerCase());
  if (!hit) throw new UserError(`${label} must be one of: ${list.join(", ")}.`);
  return hit;
}
function maxLen(value: string | null, n: number, label: string) {
  if (value && value.length > n) throw new UserError(`${label} is too long (maximum ${n} characters).`);
  return value;
}

/** Contact fields an employee may edit on their own profile. */
export function readContact(fd: FormData) {
  const personalEmail = optStr(fd, "personalEmail");
  return {
    phone: checkPhone(optStr(fd, "phone")),
    personalEmail: personalEmail ? checkEmail(personalEmail, "Personal e-mail") : null,
    address: maxLen(optStr(fd, "address"), 300, "Address"),
    city: maxLen(optStr(fd, "city"), 80, "City"),
    maritalStatus: oneOf(optStr(fd, "maritalStatus"), MARITAL_STATUSES, "Marital status"),
    bloodGroup: oneOf(optStr(fd, "bloodGroup"), BLOOD_GROUPS, "Blood group"),
  };
}

/** Personal section of the add / edit employee forms. */
export function readPersonal(fd: FormData, tz: string) {
  const firstName = maxLen(reqStr(fd, "firstName", "First name"), 60, "First name")!;
  const lastName = maxLen(reqStr(fd, "lastName", "Last name"), 60, "Last name")!;
  const dateOfBirth = optDate(fd, "dateOfBirth", "Date of birth");
  if (dateOfBirth && dateOfBirth >= today(tz)) throw new UserError("Date of birth must be in the past.");
  return {
    firstName, lastName, dateOfBirth,
    fatherName: maxLen(optStr(fd, "fatherName"), 100, "Father's name"),
    gender: oneOf(optStr(fd, "gender"), GENDERS, "Gender"),
    cnic: normalizeCnic(optStr(fd, "cnic")),
    ...readContact(fd),
  };
}

/** Makes sure every referenced org record belongs to the company (never trust ids from the client). */
export async function assertOrgRefs(companyId: string, ids: { departmentId?: string | null; designationId?: string | null; branchId?: string | null; shiftId?: string | null; managerId?: string | null }) {
  const [dep, des, br, sh, mg] = await Promise.all([
    ids.departmentId ? db.department.count({ where: { id: ids.departmentId, companyId } }) : 1,
    ids.designationId ? db.designation.count({ where: { id: ids.designationId, companyId } }) : 1,
    ids.branchId ? db.branch.count({ where: { id: ids.branchId, companyId } }) : 1,
    ids.shiftId ? db.shift.count({ where: { id: ids.shiftId, companyId } }) : 1,
    ids.managerId ? db.employee.count({ where: { id: ids.managerId, companyId } }) : 1,
  ]);
  if (!dep) throw new UserError("The selected department was not found.");
  if (!des) throw new UserError("The selected designation was not found.");
  if (!br) throw new UserError("The selected branch was not found.");
  if (!sh) throw new UserError("The selected shift was not found.");
  if (!mg) throw new UserError("The selected reporting manager was not found.");
}

export function readBank(fd: FormData) {
  const paymentMode = (oneOf(optStr(fd, "paymentMode"), PAYMENT_MODES, "Payment mode") ?? "BANK") as PaymentMode;
  const iban = optStr(fd, "iban")?.replace(/\s+/g, "").toUpperCase() ?? null;
  if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) throw new UserError("IBAN does not look valid, e.g. PK36SCBL0000001123456702.");
  return {
    paymentMode, iban,
    bankName: maxLen(optStr(fd, "bankName"), 100, "Bank name"),
    accountTitle: maxLen(optStr(fd, "accountTitle"), 100, "Account title"),
    accountNumber: maxLen(optStr(fd, "accountNumber"), 40, "Account number"),
  };
}

/** Reads and validates the whole "Add employee" form. */
export async function readNewEmployee(fd: FormData, companyId: string, tz: string): Promise<NewEmployee> {
  const personal = readPersonal(fd, tz);
  const email = checkEmail(reqStr(fd, "email", "Work e-mail"), "Work e-mail");
  const joinDate = reqDate(fd, "joinDate", "Join date");
  const contractEndDate = optDate(fd, "contractEndDate", "Contract end date");
  if (contractEndDate && contractEndDate <= joinDate) throw new UserError("Contract end date must be after the join date.");
  const refs = { departmentId: optStr(fd, "departmentId"), designationId: optStr(fd, "designationId"), branchId: optStr(fd, "branchId"), shiftId: optStr(fd, "shiftId"), managerId: optStr(fd, "managerId") };
  await assertOrgRefs(companyId, refs);
  const salaryRaw = str(fd, "basicSalary").replace(/,/g, "");
  const basicSalary = salaryRaw === "" ? null : Number(salaryRaw);
  if (basicSalary != null && (isNaN(basicSalary) || basicSalary < 0)) throw new UserError("Monthly basic salary must be a positive number.");
  const role = (oneOf(optStr(fd, "role"), ACCESS_ROLES, "System access role") ?? "EMPLOYEE") as Role;
  return {
    ...personal, ...refs, ...readBank(fd), email, joinDate, contractEndDate, basicSalary, role,
    employmentType: (oneOf(optStr(fd, "employmentType"), EMPLOYMENT_TYPES, "Employment type") ?? "FULL_TIME") as EmploymentType,
    workMode: oneOf(optStr(fd, "workMode"), WORK_MODES, "Work mode") ?? "ONSITE",
    confirmed: fd.get("confirmed") === "on",
  };
}
