"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, bool, optNum, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit } from "@/lib/notify";

const refresh = () => { revalidatePath("/settings/checklists"); revalidatePath("/onboarding"); };
const ROLES = ["HR", "MANAGER", "EMPLOYEE"];

async function ownTemplate(id: string, companyId: string) {
  const t = await db.checklistTemplate.findFirst({ where: { id, companyId } });
  if (!t) throw new UserError("Checklist not found.");
  return t;
}
async function ownItem(id: string, companyId: string) {
  const i = await db.checklistTemplateItem.findFirst({ where: { id, template: { companyId } }, include: { template: true } });
  if (!i) throw new UserError("Checklist item not found.");
  return i;
}

export async function saveTemplate(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const name = reqStr(fd, "name", "Name").slice(0, 120);
    const isDefault = bool(fd, "isDefault");
    let type: string, templateId: string;
    if (id) {
      const existing = await ownTemplate(id, s.companyId);
      type = existing.type; templateId = id;
      await db.checklistTemplate.update({ where: { id }, data: { name, isDefault } });
    } else {
      type = str(fd, "type") === "OFFBOARDING" ? "OFFBOARDING" : "ONBOARDING";
      // The first checklist of a type becomes the default automatically.
      const others = await db.checklistTemplate.count({ where: { companyId: s.companyId, type } });
      const created = await db.checklistTemplate.create({ data: { companyId: s.companyId, name, type, isDefault: isDefault || others === 0 } });
      templateId = created.id;
    }
    if (isDefault) await db.checklistTemplate.updateMany({ where: { companyId: s.companyId, type, id: { not: templateId } }, data: { isDefault: false } });
    await audit(s, id ? "UPDATE" : "CREATE", "ChecklistTemplate", templateId, `${id ? "Updated" : "Created"} ${type.toLowerCase()} checklist "${name}"`);
    refresh();
    return id ? "Checklist updated" : "Checklist created";
  });
}

export async function setDefaultTemplate(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const t = await ownTemplate(id, s.companyId);
    await db.$transaction([
      db.checklistTemplate.updateMany({ where: { companyId: s.companyId, type: t.type }, data: { isDefault: false } }),
      db.checklistTemplate.update({ where: { id }, data: { isDefault: true } }),
    ]);
    await audit(s, "UPDATE", "ChecklistTemplate", id, `Made "${t.name}" the default ${t.type.toLowerCase()} checklist`);
    refresh();
    return `"${t.name}" is now the default`;
  });
}

export async function deleteTemplate(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const t = await ownTemplate(id, s.companyId);
    await db.checklistTemplate.delete({ where: { id } });
    await audit(s, "DELETE", "ChecklistTemplate", id, `Deleted ${t.type.toLowerCase()} checklist "${t.name}"`);
    refresh();
    return "Checklist deleted";
  });
}

export async function saveItem(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const title = reqStr(fd, "title", "Title").slice(0, 200);
    const description = optStr(fd, "description");
    const role = str(fd, "assigneeRole");
    const assigneeRole = ROLES.includes(role) ? role : "HR";
    const dueInDays = optNum(fd, "dueInDays") ?? 0;
    if (!Number.isInteger(dueInDays) || dueInDays < 0 || dueInDays > 365) throw new UserError("Due in days must be a whole number between 0 and 365.");
    if (id) {
      const item = await ownItem(id, s.companyId);
      await db.checklistTemplateItem.update({ where: { id }, data: { title, description, assigneeRole, dueInDays } });
      await audit(s, "UPDATE", "ChecklistTemplate", item.templateId, `Updated item "${title}" in checklist "${item.template.name}"`);
    } else {
      const tpl = await ownTemplate(reqStr(fd, "templateId", "Checklist"), s.companyId);
      const last = await db.checklistTemplateItem.aggregate({ where: { templateId: tpl.id }, _max: { sortOrder: true } });
      await db.checklistTemplateItem.create({ data: { templateId: tpl.id, title, description, assigneeRole, dueInDays, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
      await audit(s, "UPDATE", "ChecklistTemplate", tpl.id, `Added item "${title}" to checklist "${tpl.name}"`);
    }
    refresh();
    return id ? "Item updated" : "Item added";
  });
}

export async function deleteItem(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const item = await ownItem(id, s.companyId);
    await db.checklistTemplateItem.delete({ where: { id } });
    await audit(s, "UPDATE", "ChecklistTemplate", item.templateId, `Removed item "${item.title}" from checklist "${item.template.name}"`);
    refresh();
    return "Item removed";
  });
}

/** Moves an item one position up (-1) or down (+1) and renumbers the whole checklist. */
export async function moveItem(id: string, direction: -1 | 1): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const item = await ownItem(id, s.companyId);
    const items = await db.checklistTemplateItem.findMany({ where: { templateId: item.templateId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true } });
    const from = items.findIndex((i) => i.id === id);
    const to = from + (direction === -1 ? -1 : 1);
    if (from < 0 || to < 0 || to >= items.length) return;
    [items[from], items[to]] = [items[to]!, items[from]!];
    await db.$transaction(items.map((i, idx) => db.checklistTemplateItem.update({ where: { id: i.id }, data: { sortOrder: idx + 1 } })));
    refresh();
  });
}
