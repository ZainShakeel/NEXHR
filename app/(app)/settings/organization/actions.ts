"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, bool, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit } from "@/lib/notify";

function refresh() {
  revalidatePath("/settings/organization");
  revalidatePath("/people", "layout");
}
function limit(value: string | null, n: number, label: string) {
  if (value && value.length > n) throw new UserError(`${label} is too long (maximum ${n} characters).`);
  return value;
}

// ───────────────────────────── Departments ─────────────────────────────

export async function saveDepartment(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const companyId = s.companyId;
    const id = str(fd, "id");
    const name = limit(reqStr(fd, "name", "Name"), 80, "Name")!;
    const code = limit(optStr(fd, "code"), 20, "Code");
    const description = limit(optStr(fd, "description"), 300, "Description");
    const parentId = optStr(fd, "parentId"), headId = optStr(fd, "headId");

    const clash = await db.department.findFirst({ where: { companyId, name: { equals: name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
    if (clash) throw new UserError(`A department named "${name}" already exists.`);
    if (headId && !(await db.employee.count({ where: { id: headId, companyId } }))) throw new UserError("The selected department head was not found.");
    if (parentId) {
      if (parentId === id) throw new UserError("A department cannot be its own parent.");
      const all = await db.department.findMany({ where: { companyId }, select: { id: true, parentId: true } });
      const byId = new Map(all.map((d) => [d.id, d]));
      if (!byId.has(parentId)) throw new UserError("The selected parent department was not found.");
      // Walking up from the new parent must never reach this department.
      const seen = new Set<string>();
      for (let cur: string | null | undefined = parentId; cur && !seen.has(cur); cur = byId.get(cur)?.parentId) {
        if (cur === id) throw new UserError("The parent department cannot be one of this department's own sub-departments.");
        seen.add(cur);
      }
    }
    const data = { name, code, description, parentId, headId };
    if (id) {
      const r = await db.department.updateMany({ where: { id, companyId }, data });
      if (!r.count) throw new UserError("Department not found.");
    } else await db.department.create({ data: { ...data, companyId } });
    await audit(s, id ? "UPDATE" : "CREATE", "Department", id || null, `${id ? "Updated" : "Created"} department ${name}`);
    refresh();
    return "Department saved";
  });
}

export async function deleteDepartment(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const dep = await db.department.findFirst({ where: { id, companyId: s.companyId }, include: { _count: { select: { employees: true, children: true, jobOpenings: true, announcements: true } } } });
    if (!dep) throw new UserError("Department not found.");
    if (dep._count.employees) throw new UserError(`${dep._count.employees} employee record(s) belong to ${dep.name} (including past employees). Move them to another department first.`);
    if (dep._count.children) throw new UserError(`${dep.name} has sub-departments. Move or delete them first.`);
    if (dep._count.jobOpenings) throw new UserError(`${dep.name} is used by job openings in Recruitment and cannot be deleted.`);
    if (dep._count.announcements) throw new UserError(`${dep.name} is the audience of ${dep._count.announcements} announcement(s). Delete those announcements first.`);
    await db.department.delete({ where: { id } });
    await audit(s, "DELETE", "Department", id, `Deleted department ${dep.name}`);
    refresh();
    return "Department deleted";
  });
}

// ───────────────────────────── Designations ─────────────────────────────

export async function saveDesignation(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const companyId = s.companyId;
    const id = str(fd, "id");
    const title = limit(reqStr(fd, "title", "Title"), 80, "Title")!;
    const data = { title, grade: limit(optStr(fd, "grade"), 20, "Grade"), description: limit(optStr(fd, "description"), 300, "Description") };
    const clash = await db.designation.findFirst({ where: { companyId, title: { equals: title, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
    if (clash) throw new UserError(`A designation named "${title}" already exists.`);
    if (id) {
      const r = await db.designation.updateMany({ where: { id, companyId }, data });
      if (!r.count) throw new UserError("Designation not found.");
    } else await db.designation.create({ data: { ...data, companyId } });
    await audit(s, id ? "UPDATE" : "CREATE", "Designation", id || null, `${id ? "Updated" : "Created"} designation ${title}`);
    refresh();
    return "Designation saved";
  });
}

export async function deleteDesignation(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const des = await db.designation.findFirst({ where: { id, companyId: s.companyId }, include: { _count: { select: { employees: true, jobOpenings: true } } } });
    if (!des) throw new UserError("Designation not found.");
    if (des._count.employees) throw new UserError(`${des._count.employees} employee record(s) hold the designation ${des.title} (including past employees). Change their designation first.`);
    if (des._count.jobOpenings) throw new UserError(`${des.title} is used by job openings in Recruitment and cannot be deleted.`);
    await db.designation.delete({ where: { id } });
    await audit(s, "DELETE", "Designation", id, `Deleted designation ${des.title}`);
    refresh();
    return "Designation deleted";
  });
}

// ───────────────────────────── Branches ─────────────────────────────

function coordinate(fd: FormData, key: string, label: string, max: number): number | null {
  const raw = str(fd, key);
  if (raw === "") return null;
  const n = Number(raw);
  if (isNaN(n) || n < -max || n > max) throw new UserError(`${label} must be a number between -${max} and ${max}.`);
  return n;
}

export async function saveBranch(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const companyId = s.companyId;
    const id = str(fd, "id");
    const name = limit(reqStr(fd, "name", "Name"), 80, "Name")!;
    const latitude = coordinate(fd, "latitude", "Latitude", 90), longitude = coordinate(fd, "longitude", "Longitude", 180);
    if ((latitude == null) !== (longitude == null)) throw new UserError("Enter both latitude and longitude, or leave both empty.");
    const radius = Number(str(fd, "radius") || "200");
    if (!Number.isInteger(radius) || radius < 20 || radius > 50000) throw new UserError("Geofence radius must be a whole number between 20 and 50,000 metres.");
    const isHeadOffice = bool(fd, "isHeadOffice"), isActive = bool(fd, "isActive");
    const clash = await db.branch.findFirst({ where: { companyId, name: { equals: name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
    if (clash) throw new UserError(`A branch named "${name}" already exists.`);
    const data = { name, address: limit(optStr(fd, "address"), 300, "Address"), city: limit(optStr(fd, "city"), 80, "City"), latitude, longitude, radius, isHeadOffice, isActive };
    let branchId = id;
    if (id) {
      const existing = await db.branch.findFirst({ where: { id, companyId }, include: { _count: { select: { employees: { where: { status: { in: ["ACTIVE", "PROBATION", "NOTICE_PERIOD"] } } } } } } });
      if (!existing) throw new UserError("Branch not found.");
      if (!isActive && existing._count.employees) throw new UserError(`${existing._count.employees} current employee(s) work at this branch. Transfer them before deactivating it.`);
      await db.branch.update({ where: { id }, data });
    } else branchId = (await db.branch.create({ data: { ...data, companyId } })).id;
    if (isHeadOffice) await db.branch.updateMany({ where: { companyId, id: { not: branchId }, isHeadOffice: true }, data: { isHeadOffice: false } });
    await audit(s, id ? "UPDATE" : "CREATE", "Branch", branchId, `${id ? "Updated" : "Created"} branch ${name}`);
    refresh();
    return "Branch saved";
  });
}

export async function deleteBranch(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const br = await db.branch.findFirst({ where: { id, companyId: s.companyId }, include: { _count: { select: { employees: true, jobOpenings: true, holidays: true } } } });
    if (!br) throw new UserError("Branch not found.");
    if (br._count.employees) throw new UserError(`${br._count.employees} employee record(s) belong to ${br.name} (including past employees). Transfer them first, or mark the branch inactive instead.`);
    if (br._count.jobOpenings) throw new UserError(`${br.name} is used by job openings in Recruitment. Mark it inactive instead.`);
    if (br._count.holidays) throw new UserError(`${br.name} has branch-specific holidays. Remove them first, or mark the branch inactive instead.`);
    await db.branch.delete({ where: { id } });
    await audit(s, "DELETE", "Branch", id, `Deleted branch ${br.name}`);
    refresh();
    return "Branch deleted";
  });
}
