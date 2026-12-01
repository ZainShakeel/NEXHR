"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { act, bool, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit, notifyEmployees } from "@/lib/notify";
import { parseDate, today } from "@/lib/dates";
import { fullName, round2 } from "@/lib/format";
import { ASSIGNABLE } from "@/lib/assets";

const refresh = (id?: string) => { revalidatePath("/assets"); if (id) revalidatePath(`/assets/${id}`); };

/** Admin: add or edit an asset. */
export async function saveAsset(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const name = reqStr(fd, "name", "Name");
    const tag = reqStr(fd, "tag", "Asset tag").toUpperCase();
    if (tag.length > 40) throw new UserError("The asset tag is too long.");
    const category = reqStr(fd, "category", "Category");
    const purchaseRaw = str(fd, "purchaseDate");
    const purchaseDate = purchaseRaw ? parseDate(purchaseRaw) : null;
    if (purchaseRaw && !purchaseDate) throw new UserError("Enter a valid purchase date.");
    if (purchaseDate && purchaseDate.getTime() > today(s.company.timezone).getTime()) throw new UserError("The purchase date cannot be in the future.");
    const costRaw = str(fd, "cost").replace(/,/g, "");
    if (costRaw !== "" && (isNaN(Number(costRaw)) || Number(costRaw) < 0)) throw new UserError("Enter a valid cost.");
    const cost = costRaw === "" ? null : round2(Number(costRaw));
    const data = { name, tag, category, serialNumber: optStr(fd, "serialNumber"), purchaseDate, cost, condition: optStr(fd, "condition") ?? "Good", notes: optStr(fd, "notes") };
    const clash = await db.asset.findFirst({ where: { companyId: s.companyId, tag: { equals: tag, mode: "insensitive" }, NOT: id ? { id } : undefined }, select: { name: true } });
    if (clash) throw new UserError(`The tag ${tag} is already used by "${clash.name}". Choose a different tag.`);
    let assetId = id;
    if (id) {
      const existing = await db.asset.findFirst({ where: { id, companyId: s.companyId }, select: { id: true } });
      if (!existing) throw new UserError("Asset not found.");
      await db.asset.update({ where: { id }, data });
    } else assetId = (await db.asset.create({ data: { companyId: s.companyId, ...data, status: "AVAILABLE" } })).id;
    await audit(s, id ? "UPDATE" : "CREATE", "Asset", assetId, `${id ? "Updated" : "Added"} asset ${tag} (${name})`);
    refresh(assetId);
    return id ? "Asset updated" : "Asset added";
  });
}

/** Admin: hand an available asset to an employee. */
export async function assignAsset(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const employeeId = reqStr(fd, "employeeId", "Employee");
    const note = optStr(fd, "note");
    const [asset, emp] = await Promise.all([
      db.asset.findFirst({ where: { id, companyId: s.companyId } }),
      db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId, status: { in: [...ASSIGNABLE] } }, select: { id: true, firstName: true, lastName: true } }),
    ]);
    if (!asset) throw new UserError("Asset not found.");
    if (!emp) throw new UserError("Choose an active employee.");
    if (asset.status !== "AVAILABLE") throw new UserError(asset.status === "ASSIGNED" ? "This asset is already assigned. Record its return first." : "Only available assets can be assigned.");
    await db.$transaction(async (tx) => {
      const done = await tx.asset.updateMany({ where: { id, companyId: s.companyId, status: "AVAILABLE" }, data: { status: "ASSIGNED", assignedToId: employeeId } });
      if (!done.count) throw new UserError("This asset was just assigned by someone else.");
      await tx.assetAssignment.create({ data: { assetId: id, employeeId, note } });
    });
    await notifyEmployees([employeeId], { title: "An asset was assigned to you", body: `${asset.name} (${asset.tag})${note ? ` — ${note}` : ""}`, link: "/assets?tab=mine" });
    await audit(s, "UPDATE", "Asset", id, `Assigned asset ${asset.tag} (${asset.name}) to ${fullName(emp)}`);
    refresh(id);
    return `Assigned to ${fullName(emp)}`;
  });
}

/** Admin: record the return of an assigned asset (optionally sending it for repair). */
export async function returnAsset(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const condition = optStr(fd, "condition");
    const note = optStr(fd, "note");
    const repair = bool(fd, "repair");
    const asset = await db.asset.findFirst({ where: { id, companyId: s.companyId }, include: { assignedTo: { select: { firstName: true, lastName: true } } } });
    if (!asset) throw new UserError("Asset not found.");
    if (asset.status !== "ASSIGNED") throw new UserError("This asset is not assigned to anyone.");
    const now = new Date();
    await db.$transaction(async (tx) => {
      const done = await tx.asset.updateMany({
        where: { id, companyId: s.companyId, status: "ASSIGNED" },
        data: { status: repair ? "IN_REPAIR" : "AVAILABLE", assignedToId: null, ...(condition ? { condition } : {}) },
      });
      if (!done.count) throw new UserError("This asset was just updated by someone else.");
      const open = await tx.assetAssignment.findMany({ where: { assetId: id, returnedAt: null } });
      const returnLine = `Returned${condition ? ` in ${condition.toLowerCase()} condition` : ""}${repair ? ", sent for repair" : ""}${note ? `: ${note}` : ""}`;
      for (const a of open) await tx.assetAssignment.update({ where: { id: a.id }, data: { returnedAt: now, note: [a.note, returnLine].filter(Boolean).join("\n") } });
    });
    await notifyEmployees([asset.assignedToId], { title: "Asset return recorded", body: `${asset.name} (${asset.tag}) is no longer assigned to you.`, link: "/assets?tab=mine" });
    await audit(s, "UPDATE", "Asset", id, `Recorded return of asset ${asset.tag} (${asset.name})${asset.assignedTo ? ` from ${fullName(asset.assignedTo)}` : ""}${repair ? " - sent for repair" : ""}`);
    refresh(id);
    return repair ? "Returned and sent for repair" : "Return recorded";
  });
}

/** Moves an asset between non-assigned states. */
async function setStatus(id: string, from: string[], to: string, verb: string, blocked: string, message: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const asset = await db.asset.findFirst({ where: { id, companyId: s.companyId } });
    if (!asset) throw new UserError("Asset not found.");
    if (asset.status === "ASSIGNED") throw new UserError("This asset is assigned to an employee. Record its return first.");
    if (!from.includes(asset.status)) throw new UserError(blocked);
    const done = await db.asset.updateMany({ where: { id, companyId: s.companyId, status: asset.status, assignedToId: null }, data: { status: to } });
    if (!done.count) throw new UserError("This asset was just updated by someone else.");
    await audit(s, "UPDATE", "Asset", id, `${verb} asset ${asset.tag} (${asset.name})`);
    refresh(id);
    return message;
  });
}
export async function markRepaired(id: string): Promise<ActionResult> {
  return setStatus(id, ["IN_REPAIR"], "AVAILABLE", "Marked as repaired", "This asset is not in repair.", "Marked as repaired");
}
export async function sendToRepair(id: string): Promise<ActionResult> {
  return setStatus(id, ["AVAILABLE"], "IN_REPAIR", "Sent for repair", "Only available assets can be sent for repair.", "Sent for repair");
}
export async function retireAsset(id: string): Promise<ActionResult> {
  return setStatus(id, ["AVAILABLE", "IN_REPAIR"], "RETIRED", "Retired", "This asset is already retired.", "Asset retired");
}
export async function restoreAsset(id: string): Promise<ActionResult> {
  return setStatus(id, ["RETIRED"], "AVAILABLE", "Restored", "Only retired assets can be restored.", "Asset restored to inventory");
}

/** Admin: delete an asset that has never been assigned, then go back to the inventory. */
export async function deleteAsset(id: string): Promise<ActionResult> {
  const result = await act(async () => {
    const s = await assertAdmin();
    const asset = await db.asset.findFirst({ where: { id, companyId: s.companyId }, include: { _count: { select: { assignments: true } } } });
    if (!asset) throw new UserError("Asset not found.");
    if (asset._count.assignments > 0 || asset.assignedToId) throw new UserError("This asset has an assignment history and cannot be deleted. Retire it instead.");
    const done = await db.asset.deleteMany({ where: { id, companyId: s.companyId, assignedToId: null, assignments: { none: {} } } });
    if (!done.count) throw new UserError("This asset was just updated by someone else.");
    await audit(s, "DELETE", "Asset", id, `Deleted asset ${asset.tag} (${asset.name})`);
    revalidatePath("/assets");
    return "Asset deleted";
  });
  if (result.ok) redirect("/assets?tab=inventory");
  return result;
}
