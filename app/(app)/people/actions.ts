"use server";
import { revalidatePath } from "next/cache";
import type { Employee, EmployeeStatus, EmploymentType, JobEventType } from "@prisma/client";
import { db } from "@/lib/db";
import { act, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requireSession, type Session } from "@/lib/session";
import { assertAdmin, isAdmin } from "@/lib/permissions";
import { audit, notifyAdmins, notifyEmployees } from "@/lib/notify";
import { createEmployee } from "@/lib/employees";
import { deleteFile, saveUpload } from "@/lib/files";
import { fmtDate, today } from "@/lib/dates";
import { fullName, humanize, parseCsv } from "@/lib/format";
import { DOC_CATEGORIES, EMPLOYMENT_TYPES, GENDERS, IMPORT_REQUIRED, WORK_MODES, WORKING_STATUSES } from "@/lib/people/constants";
import { assertOrgRefs, checkEmail, checkPhone, normalizeCnic, optDate, readBank, readContact, readNewEmployee, readPersonal, reqDate, strictDate } from "@/lib/people/input";

function refresh() {
  revalidatePath("/people", "layout");
  revalidatePath("/me");
}
async function adminFor(employeeId: string): Promise<{ s: Session; emp: Employee }> {
  const s = await assertAdmin();
  const emp = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId } });
  if (!emp) throw new UserError("Employee not found.");
  return { s, emp };
}
/** HR/owner, or the employee acting on their own profile. */
async function selfOrAdmin(employeeId: string): Promise<{ s: Session; emp: Employee; admin: boolean }> {
  const s = await requireSession();
  const emp = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId } });
  if (!emp) throw new UserError("Employee not found.");
  const admin = isAdmin(s);
  if (!admin && s.employeeId !== employeeId) throw new UserError("You do not have permission to do this.");
  return { s, emp, admin };
}

// ───────────────────────────── Create / import ─────────────────────────────

export async function createEmployeeAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const input = await readNewEmployee(fd, s.companyId, s.company.timezone);
    const { employee, tempPassword } = await createEmployee(s.companyId, input, s.name);
    const name = fullName(employee);
    await audit(s, "CREATE", "Employee", employee.id, `Added employee ${name} (${employee.code})`);
    refresh();
    return { message: `${name} added`, data: { id: employee.id, code: employee.code, name, email: employee.email, tempPassword } };
  });
}

export interface ImportRowResult { line: number; name: string; email: string; ok: boolean; code?: string; message: string }

export async function importEmployees(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const companyId = s.companyId;
    const file = fd.get("file");
    if (!file || typeof file === "string" || file.size === 0) throw new UserError("Please choose a CSV file to upload.");
    if (file.size > 1024 * 1024) throw new UserError("The file is too large (maximum 1 MB).");
    const table = parseCsv(await file.text());
    if (table.length < 2) throw new UserError("The file has no data rows. Download the template to see the expected format.");
    if (table.length > 301) throw new UserError("Please import at most 300 employees per file.");
    const header = table[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, "_"));
    const missing = IMPORT_REQUIRED.filter((c) => !header.includes(c));
    if (missing.length) throw new UserError(`Missing required column(s): ${missing.join(", ")}. Download the template to see the expected format.`);

    const [departments, designations, branches, existingEmployees] = await Promise.all([
      db.department.findMany({ where: { companyId }, select: { id: true, name: true } }),
      db.designation.findMany({ where: { companyId }, select: { id: true, title: true } }),
      db.branch.findMany({ where: { companyId }, select: { id: true, name: true } }),
      db.employee.findMany({ where: { companyId }, select: { id: true, email: true } }),
    ]);
    const key = (v: string) => v.trim().toLowerCase();
    const deptByName = new Map(departments.map((d) => [key(d.name), d.id]));
    const desByName = new Map(designations.map((d) => [key(d.title), d.id]));
    const branchByName = new Map(branches.map((b) => [key(b.name), b.id]));
    const empByEmail = new Map(existingEmployees.map((e) => [key(e.email), e.id]));

    const rows = table.slice(1).map((cells, i) => {
      const get = (col: string) => { const idx = header.indexOf(col); return idx < 0 ? "" : (cells[idx] ?? "").trim(); };
      return { line: i + 2, get, email: key(get("email")) };
    });
    const emailCount = new Map<string, number>();
    rows.forEach((r) => r.email && emailCount.set(r.email, (emailCount.get(r.email) ?? 0) + 1));
    const fileEmails = new Set(rows.map((r) => r.email).filter(Boolean));
    const taken = new Set((await db.user.findMany({ where: { email: { in: [...fileEmails] } }, select: { email: true } })).map((u) => u.email.toLowerCase()));
    const now = today(s.company.timezone);

    const results: ImportRowResult[] = [];
    const pendingManagers: { employeeId: string; managerEmail: string; result: ImportRowResult }[] = [];
    let created = 0, newDepartments = 0, newDesignations = 0;

    for (const r of rows) {
      const firstName = r.get("first_name"), lastName = r.get("last_name");
      const result: ImportRowResult = { line: r.line, name: `${firstName} ${lastName}`.trim() || "(no name)", email: r.email, ok: false, message: "" };
      results.push(result);
      try {
        // ── validate ──
        if (!firstName) throw new UserError("first_name is required.");
        if (!lastName) throw new UserError("last_name is required.");
        if (!r.email) throw new UserError("email is required.");
        checkEmail(r.email, "email");
        if ((emailCount.get(r.email) ?? 0) > 1) throw new UserError("This e-mail appears more than once in the file.");
        if (taken.has(r.email)) throw new UserError("This e-mail is already in use.");
        if (!r.get("join_date")) throw new UserError("join_date is required.");
        const joinDate = strictDate(r.get("join_date"));
        if (!joinDate) throw new UserError("join_date must be a valid date in YYYY-MM-DD format.");
        let dateOfBirth: Date | null = null;
        if (r.get("date_of_birth")) {
          dateOfBirth = strictDate(r.get("date_of_birth"));
          if (!dateOfBirth) throw new UserError("date_of_birth must be a valid date in YYYY-MM-DD format.");
          if (dateOfBirth >= now) throw new UserError("date_of_birth must be in the past.");
        }
        const typeRaw = r.get("employment_type").toUpperCase().replace(/[\s-]+/g, "_");
        if (typeRaw && !(EMPLOYMENT_TYPES as readonly string[]).includes(typeRaw)) throw new UserError(`employment_type must be one of ${EMPLOYMENT_TYPES.join(", ")}.`);
        const genderRaw = r.get("gender");
        const gender = genderRaw ? GENDERS.find((g) => g.toLowerCase() === genderRaw.toLowerCase()) : null;
        if (genderRaw && !gender) throw new UserError(`gender must be one of ${GENDERS.join(", ")}.`);
        const salaryRaw = r.get("basic_salary").replace(/,/g, "");
        const basicSalary = salaryRaw ? Number(salaryRaw) : null;
        if (basicSalary != null && (isNaN(basicSalary) || basicSalary < 0)) throw new UserError("basic_salary must be a positive number.");
        const branchName = r.get("branch");
        const branchId = branchName ? branchByName.get(key(branchName)) : null;
        if (branchName && !branchId) throw new UserError(`Branch "${branchName}" does not exist. Create it in Settings > Organization first.`);
        const managerEmail = key(r.get("manager_email"));
        if (managerEmail && managerEmail === r.email) throw new UserError("manager_email cannot be the employee's own e-mail.");
        if (managerEmail && !empByEmail.has(managerEmail) && !fileEmails.has(managerEmail)) throw new UserError(`Manager ${managerEmail} was not found.`);
        const cnic = normalizeCnic(r.get("cnic") || null);
        const phone = checkPhone(r.get("phone") || null, "phone");
        const personalEmail = r.get("personal_email") ? checkEmail(r.get("personal_email"), "personal_email") : null;

        // ── department / designation: matched by name, created when missing ──
        let departmentId: string | null = null;
        const deptName = r.get("department");
        if (deptName) {
          departmentId = deptByName.get(key(deptName)) ?? null;
          if (!departmentId) {
            departmentId = (await db.department.create({ data: { companyId, name: deptName } })).id;
            deptByName.set(key(deptName), departmentId);
            newDepartments++;
          }
        }
        let designationId: string | null = null;
        const desTitle = r.get("designation");
        if (desTitle) {
          designationId = desByName.get(key(desTitle)) ?? null;
          if (!designationId) {
            designationId = (await db.designation.create({ data: { companyId, title: desTitle } })).id;
            desByName.set(key(desTitle), designationId);
            newDesignations++;
          }
        }

        const { employee } = await createEmployee(companyId, {
          firstName, lastName, email: r.email, joinDate, dateOfBirth, gender: gender ?? null, cnic, phone, personalEmail,
          fatherName: r.get("father_name") || null, address: r.get("address") || null, city: r.get("city") || null,
          departmentId, designationId, branchId: branchId ?? null, managerId: empByEmail.get(managerEmail) ?? null,
          employmentType: (typeRaw || "FULL_TIME") as EmploymentType, basicSalary,
          confirmed: ["yes", "y", "true", "1"].includes(r.get("confirmed").toLowerCase()), silent: true,
        }, s.name);
        empByEmail.set(r.email, employee.id);
        result.ok = true;
        result.code = employee.code;
        result.message = "Created";
        created++;
        if (managerEmail && !employee.managerId) pendingManagers.push({ employeeId: employee.id, managerEmail, result });
      } catch (e) {
        if (e instanceof UserError) result.message = e.message;
        else { console.error("[people.import]", e); result.message = "Unexpected error while creating this employee."; }
      }
    }
    // Managers that appear later in the same file can only be linked once everyone exists.
    for (const p of pendingManagers) {
      const managerId = empByEmail.get(p.managerEmail);
      if (managerId) await db.employee.update({ where: { id: p.employeeId }, data: { managerId } });
      else p.result.message = `Created, but manager ${p.managerEmail} could not be linked (that row failed).`;
    }
    if (created) {
      await audit(s, "CREATE", "Employee", null, `Imported ${created} employee(s) from CSV${newDepartments ? `, created ${newDepartments} department(s)` : ""}${newDesignations ? `, created ${newDesignations} designation(s)` : ""}`);
      refresh();
    }
    const failed = results.length - created;
    return { message: `${created} employee(s) imported${failed ? `, ${failed} row(s) skipped` : ""}`, data: { results, created, failed, newDepartments, newDesignations } };
  });
}

// ───────────────────────────── Profile edits ─────────────────────────────

export async function updateEmployee(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp } = await adminFor(employeeId);
    const personal = readPersonal(fd, s.company.timezone);
    const email = checkEmail(reqStr(fd, "email", "Work e-mail"), "Work e-mail");
    const joinDate = reqDate(fd, "joinDate", "Join date");
    const probationEndDate = optDate(fd, "probationEndDate", "Probation end date");
    const contractEndDate = optDate(fd, "contractEndDate", "Contract end date");
    if (contractEndDate && contractEndDate <= joinDate) throw new UserError("Contract end date must be after the join date.");
    if (probationEndDate && probationEndDate < joinDate) throw new UserError("Probation end date cannot be before the join date.");
    if (email !== emp.email) {
      const [userClash, empClash] = await Promise.all([
        db.user.findFirst({ where: { email, ...(emp.userId ? { id: { not: emp.userId } } : {}) }, select: { id: true } }),
        db.employee.findFirst({ where: { companyId: s.companyId, email, id: { not: emp.id } }, select: { id: true } }),
      ]);
      if (userClash || empClash) throw new UserError(`The e-mail ${email} is already in use.`);
    }
    const name = `${personal.firstName} ${personal.lastName}`.trim();
    await db.$transaction(async (tx) => {
      await tx.employee.update({
        where: { id: emp.id },
        data: { ...personal, email, joinDate, probationEndDate, contractEndDate, nationality: optStr(fd, "nationality"), ntn: optStr(fd, "ntn"), eobiNumber: optStr(fd, "eobiNumber") },
      });
      if (emp.userId) await tx.user.update({ where: { id: emp.userId }, data: { email, name } });
    });
    await audit(s, "UPDATE", "Employee", emp.id, `Updated profile of ${name} (${emp.code})${email !== emp.email ? `; login e-mail changed to ${email}` : ""}`);
    if (s.employeeId !== emp.id) {
      await notifyEmployees([emp.id], { title: "Your profile was updated by HR", body: email !== emp.email ? `Your sign-in e-mail is now ${email}.` : "Please review your details.", link: "/me" });
    }
    refresh();
    return "Profile updated";
  });
}

export async function updateContact(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp, admin } = await selfOrAdmin(employeeId);
    await db.employee.update({ where: { id: emp.id }, data: readContact(fd) });
    if (admin) await audit(s, "UPDATE", "Employee", emp.id, `Updated contact details of ${fullName(emp)} (${emp.code})`);
    refresh();
    return "Contact details updated";
  });
}

export async function uploadAvatar(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp } = await selfOrAdmin(employeeId);
    const fileId = await saveUpload(s, fd.get("file"), { isPublic: false, ownerEmployeeId: emp.id, accept: /^image\/(png|jpe?g|webp|gif)$/ });
    if (!fileId) throw new UserError("Please choose an image (PNG, JPG or WebP, up to 5 MB).");
    await db.employee.update({ where: { id: emp.id }, data: { avatarFileId: fileId } });
    await deleteFile(emp.avatarFileId, s.companyId);
    refresh();
    return "Photo updated";
  });
}
export async function removeAvatar(employeeId: string): Promise<ActionResult> {
  return act(async () => {
    const { s, emp } = await selfOrAdmin(employeeId);
    await db.employee.update({ where: { id: emp.id }, data: { avatarFileId: null } });
    await deleteFile(emp.avatarFileId, s.companyId);
    refresh();
    return "Photo removed";
  });
}

export async function updateBank(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp } = await adminFor(employeeId);
    await db.employee.update({ where: { id: emp.id }, data: { ...readBank(fd), ntn: optStr(fd, "ntn"), eobiNumber: optStr(fd, "eobiNumber") } });
    await audit(s, "UPDATE", "Employee", emp.id, `Updated bank / payment details of ${fullName(emp)} (${emp.code})`);
    if (s.employeeId !== emp.id) await notifyEmployees([emp.id], { title: "Your bank / payment details were updated", body: "Please check them and contact HR if anything is wrong.", link: "/me?tab=compensation", type: "WARNING" });
    refresh();
    return "Payment details updated";
  });
}

// ───────────────────────────── Job changes (each writes JobHistory, notifies, audits) ─────────────────────────────

async function recordJobChange(s: Session, emp: Employee, o: { type: JobEventType; from: string | null; to: string; date: Date; note: string | null; title: string; summary: string }) {
  await db.jobHistory.create({ data: { employeeId: emp.id, type: o.type, effectiveDate: o.date, fromValue: o.from, toValue: o.to, note: o.note, createdByName: s.name } });
  if (s.employeeId !== emp.id) {
    await notifyEmployees([emp.id], { title: o.title, body: `${o.from ? `${o.from} → ` : ""}${o.to} (effective ${fmtDate(o.date)})`, link: "/me?tab=job", type: "INFO" });
  }
  await audit(s, "UPDATE", "Employee", emp.id, `${o.summary} — ${fullName(emp)} (${emp.code})`);
  refresh();
}
function effective(fd: FormData, tz: string) {
  return optDate(fd, "effectiveDate", "Effective date") ?? today(tz);
}

export async function promoteEmployee(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp } = await adminFor(employeeId);
    const designationId = reqStr(fd, "designationId", "New designation");
    if (designationId === emp.designationId) throw new UserError("Please choose a different designation.");
    const [next, prev] = await Promise.all([
      db.designation.findFirst({ where: { id: designationId, companyId: s.companyId } }),
      emp.designationId ? db.designation.findUnique({ where: { id: emp.designationId } }) : null,
    ]);
    if (!next) throw new UserError("The selected designation was not found.");
    await db.employee.update({ where: { id: emp.id }, data: { designationId } });
    await recordJobChange(s, emp, { type: "PROMOTION", from: prev?.title ?? null, to: next.title, date: effective(fd, s.company.timezone), note: optStr(fd, "note"), title: `Your designation is now ${next.title}`, summary: `Changed designation to ${next.title}` });
    return "Designation updated";
  });
}

export async function transferEmployee(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp } = await adminFor(employeeId);
    const departmentId = optStr(fd, "departmentId"), branchId = optStr(fd, "branchId");
    if (departmentId === emp.departmentId && branchId === emp.branchId) throw new UserError("Nothing changed - choose a different department or branch.");
    await assertOrgRefs(s.companyId, { departmentId, branchId });
    const ids = [departmentId, emp.departmentId].filter(Boolean) as string[];
    const bids = [branchId, emp.branchId].filter(Boolean) as string[];
    const [deps, brs] = await Promise.all([
      db.department.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
      db.branch.findMany({ where: { id: { in: bids } }, select: { id: true, name: true } }),
    ]);
    const label = (d: string | null, b: string | null) => `${deps.find((x) => x.id === d)?.name ?? "No department"} · ${brs.find((x) => x.id === b)?.name ?? "No branch"}`;
    await db.employee.update({ where: { id: emp.id }, data: { departmentId, branchId } });
    const to = label(departmentId, branchId);
    await recordJobChange(s, emp, { type: "TRANSFER", from: label(emp.departmentId, emp.branchId), to, date: effective(fd, s.company.timezone), note: optStr(fd, "note"), title: "You have been transferred", summary: `Transferred to ${to}` });
    return "Transfer saved";
  });
}

export async function changeManager(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp } = await adminFor(employeeId);
    const managerId = optStr(fd, "managerId");
    if (managerId === emp.managerId) throw new UserError("Please choose a different reporting manager.");
    if (managerId === emp.id) throw new UserError("An employee cannot report to themselves.");
    const all = await db.employee.findMany({ where: { companyId: s.companyId }, select: { id: true, managerId: true, firstName: true, lastName: true } });
    const byId = new Map(all.map((e) => [e.id, e]));
    if (managerId) {
      if (!byId.has(managerId)) throw new UserError("The selected reporting manager was not found.");
      // Walk up from the new manager: reaching this employee would create a loop.
      const seen = new Set<string>();
      for (let cur = byId.get(managerId); cur?.managerId && !seen.has(cur.id); cur = byId.get(cur.managerId)) {
        seen.add(cur.id);
        if (cur.managerId === emp.id) throw new UserError(`${fullName(byId.get(managerId)!)} reports (directly or indirectly) to ${fullName(emp)}, so this would create a loop.`);
      }
    }
    const nameOf = (id: string | null) => (id && byId.get(id) ? fullName(byId.get(id)!) : "No manager");
    await db.employee.update({ where: { id: emp.id }, data: { managerId } });
    await recordJobChange(s, emp, { type: "MANAGER_CHANGE", from: nameOf(emp.managerId), to: nameOf(managerId), date: effective(fd, s.company.timezone), note: optStr(fd, "note"), title: managerId ? `You now report to ${nameOf(managerId)}` : "Your reporting manager was removed", summary: `Changed manager to ${nameOf(managerId)}` });
    if (managerId) await notifyEmployees([managerId], { title: `${fullName(emp)} now reports to you`, link: `/people/${emp.id}` });
    return "Reporting manager updated";
  });
}

/** Shift, employment type and work mode. */
export async function changeTerms(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp } = await adminFor(employeeId);
    const shiftId = optStr(fd, "shiftId");
    const employmentType = str(fd, "employmentType") as EmploymentType;
    const workMode = str(fd, "workMode");
    if (!(EMPLOYMENT_TYPES as readonly string[]).includes(employmentType)) throw new UserError("Please choose an employment type.");
    if (!WORK_MODES.includes(workMode)) throw new UserError("Please choose a work mode.");
    if (shiftId === emp.shiftId && employmentType === emp.employmentType && workMode === emp.workMode) throw new UserError("Nothing changed.");
    await assertOrgRefs(s.companyId, { shiftId });
    const shifts = await db.shift.findMany({ where: { id: { in: [shiftId, emp.shiftId].filter(Boolean) as string[] } }, select: { id: true, name: true } });
    const label = (type: string, mode: string, sh: string | null) => `${humanize(type)} · ${humanize(mode)} · ${shifts.find((x) => x.id === sh)?.name ?? "No shift"}`;
    await db.employee.update({ where: { id: emp.id }, data: { shiftId, employmentType, workMode } });
    const to = label(employmentType, workMode, shiftId);
    await recordJobChange(s, emp, { type: "STATUS_CHANGE", from: label(emp.employmentType, emp.workMode, emp.shiftId), to, date: effective(fd, s.company.timezone), note: optStr(fd, "note") ?? "Shift / employment terms changed", title: "Your shift / employment terms were updated", summary: `Changed employment terms to ${to}` });
    return "Employment terms updated";
  });
}

export async function confirmProbation(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp } = await adminFor(employeeId);
    if (emp.status !== "PROBATION") throw new UserError("Only employees on probation can be confirmed.");
    const date = effective(fd, s.company.timezone);
    if (date < emp.joinDate) throw new UserError("Confirmation date cannot be before the join date.");
    await db.employee.update({ where: { id: emp.id }, data: { status: "ACTIVE", confirmationDate: date } });
    await recordJobChange(s, emp, { type: "CONFIRMATION", from: "Probation", to: "Confirmed", date, note: optStr(fd, "note"), title: "Congratulations - your employment has been confirmed", summary: "Confirmed probation" });
    return "Employee confirmed";
  });
}

export async function changeStatus(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp } = await adminFor(employeeId);
    const status = str(fd, "status") as EmployeeStatus;
    if (!(WORKING_STATUSES as readonly string[]).includes(status)) throw new UserError("Choose Probation, Active or Notice period. Resignations and terminations are handled in Offboarding.");
    if (status === emp.status) throw new UserError("The employee already has this status.");
    const date = effective(fd, s.company.timezone);
    const wasExited = emp.status === "RESIGNED" || emp.status === "TERMINATED";
    if (wasExited) {
      const company = await db.company.findUnique({ where: { id: s.companyId }, select: { plan: { select: { name: true, maxEmployees: true } } } });
      if (company?.plan) {
        const active = await db.employee.count({ where: { companyId: s.companyId, status: { in: [...WORKING_STATUSES] } } });
        if (active >= company.plan.maxEmployees) throw new UserError(`Your ${company.plan.name} plan allows up to ${company.plan.maxEmployees} employees. Please upgrade to reinstate this employee.`);
      }
    }
    await db.employee.update({
      where: { id: emp.id },
      data: {
        status, ...(wasExited ? { exitDate: null } : {}),
        ...(status === "ACTIVE" && !emp.confirmationDate ? { confirmationDate: date } : {}),
      },
    });
    if (wasExited && emp.userId) await db.user.update({ where: { id: emp.userId }, data: { isActive: true } });
    await recordJobChange(s, emp, { type: "STATUS_CHANGE", from: humanize(emp.status), to: humanize(status), date, note: optStr(fd, "note") ?? (wasExited ? "Reinstated" : null), title: `Your employment status is now ${humanize(status)}`, summary: `Changed status to ${humanize(status)}` });
    return wasExited ? "Employee reinstated" : "Status updated";
  });
}

// ───────────────────────────── Documents ─────────────────────────────

export async function uploadDocument(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp, admin } = await selfOrAdmin(employeeId);
    const title = reqStr(fd, "title", "Title");
    if (title.length > 120) throw new UserError("Title is too long (maximum 120 characters).");
    const category = DOC_CATEGORIES.includes(str(fd, "category")) ? str(fd, "category") : "Other";
    const expiryDate = optDate(fd, "expiryDate", "Expiry date");
    const fileId = await saveUpload(s, fd.get("file"), { isPublic: false, ownerEmployeeId: emp.id });
    if (!fileId) throw new UserError("Please choose a file to upload (up to 5 MB).");
    const doc = await db.employeeDocument.create({ data: { employeeId: emp.id, title, category, fileId, expiryDate } });
    if (admin) {
      await audit(s, "CREATE", "EmployeeDocument", doc.id, `Uploaded document "${title}" for ${fullName(emp)} (${emp.code})`);
      if (s.employeeId !== emp.id) await notifyEmployees([emp.id], { title: `HR added a document to your profile: ${title}`, link: "/me?tab=documents" });
    } else {
      await notifyAdmins(s.companyId, { title: `${fullName(emp)} uploaded a document: ${title}`, body: category, link: `/people/${emp.id}?tab=documents` });
    }
    refresh();
    return "Document uploaded";
  });
}

export async function deleteDocument(documentId: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const doc = await db.employeeDocument.findFirst({ where: { id: documentId, employee: { companyId: s.companyId } }, include: { employee: true } });
    if (!doc) throw new UserError("Document not found.");
    const admin = isAdmin(s);
    if (!admin) {
      // Employees may remove only what they uploaded themselves.
      const file = await db.storedFile.findFirst({ where: { id: doc.fileId, companyId: s.companyId }, select: { uploadedByName: true } });
      if (s.employeeId !== doc.employeeId || file?.uploadedByName !== s.name) throw new UserError("Only HR can remove this document.");
    }
    await db.employeeDocument.delete({ where: { id: doc.id } });
    await deleteFile(doc.fileId, s.companyId);
    if (admin) await audit(s, "DELETE", "EmployeeDocument", doc.id, `Deleted document "${doc.title}" of ${fullName(doc.employee)} (${doc.employee.code})`);
    refresh();
    return "Document deleted";
  });
}

// ───────────────────────────── Family & background ─────────────────────────────

export async function saveEmergencyContact(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { emp } = await selfOrAdmin(employeeId);
    const data = { name: reqStr(fd, "name", "Name"), relation: reqStr(fd, "relation", "Relation"), phone: checkPhone(reqStr(fd, "phone", "Phone"))!, address: optStr(fd, "address") };
    const id = str(fd, "id");
    if (id) {
      const r = await db.emergencyContact.updateMany({ where: { id, employeeId: emp.id }, data });
      if (!r.count) throw new UserError("Contact not found.");
    } else await db.emergencyContact.create({ data: { ...data, employeeId: emp.id } });
    refresh();
    return "Emergency contact saved";
  });
}
export async function deleteEmergencyContact(employeeId: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const { emp } = await selfOrAdmin(employeeId);
    await db.emergencyContact.deleteMany({ where: { id, employeeId: emp.id } });
    refresh();
    return "Emergency contact removed";
  });
}

export async function saveEducation(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { s, emp } = await selfOrAdmin(employeeId);
    const yearRaw = str(fd, "year");
    const year = yearRaw ? Number(yearRaw) : null;
    if (year != null && (!Number.isInteger(year) || year < 1950 || year > today(s.company.timezone).getUTCFullYear() + 8)) throw new UserError("Please enter a valid year.");
    const data = { degree: reqStr(fd, "degree", "Degree"), institute: reqStr(fd, "institute", "Institute"), year, grade: optStr(fd, "grade") };
    const id = str(fd, "id");
    if (id) {
      const r = await db.education.updateMany({ where: { id, employeeId: emp.id }, data });
      if (!r.count) throw new UserError("Record not found.");
    } else await db.education.create({ data: { ...data, employeeId: emp.id } });
    refresh();
    return "Education saved";
  });
}
export async function deleteEducation(employeeId: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const { emp } = await selfOrAdmin(employeeId);
    await db.education.deleteMany({ where: { id, employeeId: emp.id } });
    refresh();
    return "Education removed";
  });
}

export async function saveExperience(employeeId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const { emp } = await selfOrAdmin(employeeId);
    const fromDate = optDate(fd, "fromDate", "From date"), toDate = optDate(fd, "toDate", "To date");
    if (fromDate && toDate && toDate < fromDate) throw new UserError("The end date cannot be before the start date.");
    const data = { company: reqStr(fd, "company", "Company"), title: reqStr(fd, "title", "Job title"), fromDate, toDate, notes: optStr(fd, "notes") };
    const id = str(fd, "id");
    if (id) {
      const r = await db.workExperience.updateMany({ where: { id, employeeId: emp.id }, data });
      if (!r.count) throw new UserError("Record not found.");
    } else await db.workExperience.create({ data: { ...data, employeeId: emp.id } });
    refresh();
    return "Work experience saved";
  });
}
export async function deleteExperience(employeeId: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const { emp } = await selfOrAdmin(employeeId);
    await db.workExperience.deleteMany({ where: { id, employeeId: emp.id } });
    refresh();
    return "Work experience removed";
  });
}
