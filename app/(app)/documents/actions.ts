"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, bool, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requireSession } from "@/lib/session";
import { assertAdmin, myEmployeeId } from "@/lib/permissions";
import { audit, notifyEmployees } from "@/lib/notify";
import { deleteFile, saveUpload } from "@/lib/files";
import { fullName } from "@/lib/format";
import { POLICY_CATEGORIES, WORKING_STATUSES } from "@/lib/documents";
import { renderLetter } from "@/lib/documents/render";

// ───────────────────────── Company documents ─────────────────────────

export async function savePolicy(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const title = reqStr(fd, "title", "Title").slice(0, 200);
    const categoryRaw = str(fd, "category") || "Policy";
    const category = (POLICY_CATEGORIES as readonly string[]).includes(categoryRaw) ? categoryRaw : "Other";
    const description = optStr(fd, "description");
    const body = optStr(fd, "body");
    const requiresAck = bool(fd, "requiresAck");
    const existing = id ? await db.policyDocument.findFirst({ where: { id, companyId: s.companyId } }) : null;
    if (id && !existing) throw new UserError("Document not found.");

    const file = fd.get("file");
    const hasNewFile = !!file && typeof file !== "string" && file.size > 0;
    const removeFile = bool(fd, "removeFile") && !hasNewFile;
    const keepsFile = !!existing?.fileId && !removeFile;
    if (!body && !hasNewFile && !keepsFile) throw new UserError("Add the document text or attach a file so employees have something to read.");
    // No owner: every employee of the company may open it through /api/files/[id].
    const uploaded = hasNewFile ? await saveUpload(s, file, {}) : null;
    const fileId = uploaded ?? (removeFile ? null : existing?.fileId ?? null);

    if (existing) {
      await db.policyDocument.update({ where: { id: existing.id }, data: { title, category, description, body, requiresAck, fileId } });
      if (existing.fileId && existing.fileId !== fileId) await deleteFile(existing.fileId, s.companyId);
      await audit(s, "UPDATE", "PolicyDocument", existing.id, `Updated document "${title}"`);
      revalidatePath("/documents");
      revalidatePath(`/documents/policies/${existing.id}`);
      return "Document updated";
    }
    const created = await db.policyDocument.create({ data: { companyId: s.companyId, title, category, description, body, requiresAck, fileId } });
    const people = await db.employee.findMany({
      where: { companyId: s.companyId, status: { in: [...WORKING_STATUSES] }, ...(s.employeeId ? { id: { not: s.employeeId } } : {}) }, select: { id: true },
    });
    await notifyEmployees(people.map((p) => p.id), requiresAck
      ? { title: `Please read and acknowledge: ${title}`, body: "A new company document needs your acknowledgement.", link: `/documents/policies/${created.id}`, type: "ACTION" }
      : { title: `New company document: ${title}`, body: description ?? undefined, link: `/documents/policies/${created.id}` });
    await audit(s, "CREATE", "PolicyDocument", created.id, `Published document "${title}"`);
    revalidatePath("/documents");
    return "Document published";
  });
}

export async function deletePolicy(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const existing = await db.policyDocument.findFirst({ where: { id, companyId: s.companyId } });
    if (!existing) throw new UserError("Document not found.");
    await db.policyDocument.delete({ where: { id: existing.id } });
    await deleteFile(existing.fileId, s.companyId);
    await audit(s, "DELETE", "PolicyDocument", id, `Deleted document "${existing.title}"`);
    revalidatePath("/documents");
    return "Document deleted";
  });
}

export async function acknowledgePolicy(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const employeeId = myEmployeeId(s);
    const policy = await db.policyDocument.findFirst({ where: { id, companyId: s.companyId } });
    if (!policy) throw new UserError("Document not found.");
    if (!policy.requiresAck) throw new UserError("This document does not need an acknowledgement.");
    await db.policyAck.upsert({ where: { policyId_employeeId: { policyId: policy.id, employeeId } }, update: {}, create: { policyId: policy.id, employeeId } });
    revalidatePath("/documents");
    revalidatePath(`/documents/policies/${policy.id}`);
    return "Thank you — your acknowledgement was recorded";
  });
}

export async function remindPolicy(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const policy = await db.policyDocument.findFirst({ where: { id, companyId: s.companyId } });
    if (!policy) throw new UserError("Document not found.");
    if (!policy.requiresAck) throw new UserError("This document does not need an acknowledgement.");
    const pending = await db.employee.findMany({
      where: { companyId: s.companyId, status: { in: [...WORKING_STATUSES] }, policyAcks: { none: { policyId: policy.id } } }, select: { id: true },
    });
    if (pending.length === 0) throw new UserError("Everyone has already acknowledged this document.");
    await notifyEmployees(pending.map((p) => p.id), {
      title: `Reminder: please acknowledge "${policy.title}"`, body: "Open the document, read it and confirm that you have understood it.", link: `/documents/policies/${policy.id}`, type: "ACTION",
    });
    await audit(s, "UPDATE", "PolicyDocument", policy.id, `Sent acknowledgement reminder for "${policy.title}" to ${pending.length} employees`);
    return `Reminder sent to ${pending.length} employee${pending.length === 1 ? "" : "s"}`;
  });
}

// ───────────────────────── Letter templates ─────────────────────────

export async function saveTemplate(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const name = reqStr(fd, "name", "Template name").slice(0, 120);
    const raw = fd.get("body");
    const body = typeof raw === "string" ? raw.replace(/\r\n/g, "\n").trimEnd() : "";
    if (!body.trim()) throw new UserError("Template text is required.");
    if (id) {
      const existing = await db.letterTemplate.findFirst({ where: { id, companyId: s.companyId } });
      if (!existing) throw new UserError("Template not found.");
      await db.letterTemplate.update({ where: { id }, data: { name, body } });
    } else await db.letterTemplate.create({ data: { companyId: s.companyId, name, body } });
    await audit(s, id ? "UPDATE" : "CREATE", "LetterTemplate", id || null, `Saved letter template ${name}`);
    revalidatePath("/documents");
    return id ? "Template updated" : "Template created";
  });
}

export async function deleteTemplate(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const existing = await db.letterTemplate.findFirst({ where: { id, companyId: s.companyId } });
    if (!existing) throw new UserError("Template not found.");
    await db.letterTemplate.delete({ where: { id: existing.id } }); // issued letters keep their text (templateId is set to null)
    await audit(s, "DELETE", "LetterTemplate", id, `Deleted letter template ${existing.name}`);
    revalidatePath("/documents");
    return "Template deleted";
  });
}

// ───────────────────────── Letters ─────────────────────────

/** Renders a template for an employee; the result is shown in an editable preview before the letter is issued. */
export async function previewLetter(employeeId: string, templateId: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    if (!employeeId) throw new UserError("Please choose an employee.");
    if (!templateId) throw new UserError("Please choose a template.");
    const template = await db.letterTemplate.findFirst({ where: { id: templateId, companyId: s.companyId } });
    if (!template) throw new UserError("Template not found.");
    const { body, missing } = await renderLetter(s.companyId, employeeId, template.body);
    return { data: { title: template.name, body, missing } };
  });
}

export async function issueLetter(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const employee = await db.employee.findFirst({ where: { id: str(fd, "employeeId"), companyId: s.companyId }, select: { id: true, firstName: true, lastName: true } });
    if (!employee) throw new UserError("Please choose an employee.");
    const templateId = str(fd, "templateId");
    const template = templateId ? await db.letterTemplate.findFirst({ where: { id: templateId, companyId: s.companyId }, select: { id: true } }) : null;
    const title = reqStr(fd, "title", "Letter title").slice(0, 160);
    const raw = fd.get("body");
    const body = typeof raw === "string" ? raw.replace(/\r\n/g, "\n").trim() : "";
    if (!body) throw new UserError("The letter is empty. Generate the preview first.");
    const left = body.match(/\{\{[^}]*\}\}/);
    if (left) throw new UserError(`The letter still contains the placeholder ${left[0]}. Replace it with the real text before issuing.`);
    const letter = await db.letter.create({ data: { companyId: s.companyId, employeeId: employee.id, templateId: template?.id ?? null, title, body, issuedByName: s.name } });
    await notifyEmployees([employee.id], { title: `A letter was issued to you: ${title}`, body: "Open it to read, print or save it as a PDF.", link: `/documents/letters/${letter.id}` });
    await audit(s, "CREATE", "Letter", letter.id, `Issued "${title}" to ${fullName(employee)}`);
    revalidatePath("/documents");
    return { message: `Letter issued to ${fullName(employee)}`, data: { id: letter.id } };
  });
}

export async function deleteLetter(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const letter = await db.letter.findFirst({ where: { id, companyId: s.companyId }, include: { employee: { select: { firstName: true, lastName: true } } } });
    if (!letter) throw new UserError("Letter not found.");
    await db.letter.delete({ where: { id: letter.id } });
    await audit(s, "DELETE", "Letter", id, `Deleted letter "${letter.title}" issued to ${fullName(letter.employee)}`);
    revalidatePath("/documents");
    return "Letter deleted";
  });
}
