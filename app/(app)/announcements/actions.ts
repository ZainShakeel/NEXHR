"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, bool, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit, notifyEmployees } from "@/lib/notify";
import { parseDateTimeLocal } from "@/lib/dates";

export async function saveAnnouncement(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const tz = s.company.timezone;
    const id = str(fd, "id");
    const title = reqStr(fd, "title", "Title").slice(0, 200);
    const body = reqStr(fd, "body", "Message");
    const pinned = bool(fd, "pinned");
    const now = new Date();

    const departmentId = str(fd, "departmentId") || null;
    let audience = "the whole company";
    if (departmentId) {
      const dept = await db.department.findFirst({ where: { id: departmentId, companyId: s.companyId }, select: { name: true } });
      if (!dept) throw new UserError("Department not found.");
      audience = `the ${dept.name} department`;
    }
    const publishRaw = str(fd, "publishAt");
    const publishInput = publishRaw ? parseDateTimeLocal(publishRaw, tz) : null;
    if (publishRaw && !publishInput) throw new UserError("Please enter a valid publish date and time.");
    const expiresRaw = str(fd, "expiresAt");
    const expiresAt = expiresRaw ? parseDateTimeLocal(expiresRaw, tz) : null;
    if (expiresRaw && !expiresAt) throw new UserError("Please enter a valid expiry date and time.");

    if (id) {
      const existing = await db.announcement.findFirst({ where: { id, companyId: s.companyId } });
      if (!existing) throw new UserError("Announcement not found.");
      const publishAt = publishInput ?? existing.publishAt;
      if (expiresAt && expiresAt <= publishAt) throw new UserError("The expiry must be after the publish time.");
      await db.announcement.update({ where: { id }, data: { title, body, departmentId, pinned, publishAt, expiresAt } });
      await audit(s, "UPDATE", "Announcement", id, `Updated announcement "${title}"`);
      revalidatePath("/announcements");
      revalidatePath("/dashboard");
      return "Announcement updated";
    }

    const publishAt = publishInput ?? now;
    if (expiresAt && expiresAt <= publishAt) throw new UserError("The expiry must be after the publish time.");
    if (expiresAt && expiresAt <= now) throw new UserError("The expiry is already in the past.");
    const created = await db.announcement.create({ data: { companyId: s.companyId, title, body, departmentId, pinned, publishAt, expiresAt, authorName: s.name } });
    const live = publishAt.getTime() <= now.getTime() + 60_000;
    if (live) {
      const people = await db.employee.findMany({
        where: { companyId: s.companyId, status: { in: ["ACTIVE", "PROBATION", "NOTICE_PERIOD"] }, ...(departmentId ? { departmentId } : {}), ...(s.employeeId ? { id: { not: s.employeeId } } : {}) },
        select: { id: true },
      });
      await notifyEmployees(people.map((p) => p.id), {
        title: `New announcement: ${title}`, body: body.length > 160 ? `${body.slice(0, 160)}…` : body, link: `/announcements#a-${created.id}`,
      });
    }
    await audit(s, "CREATE", "Announcement", created.id, `${live ? "Published" : "Scheduled"} announcement "${title}" for ${audience}`);
    revalidatePath("/announcements");
    revalidatePath("/dashboard");
    return live ? `Published to ${audience}` : "Announcement scheduled";
  });
}

export async function deleteAnnouncement(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const existing = await db.announcement.findFirst({ where: { id, companyId: s.companyId }, select: { title: true } });
    if (!existing) throw new UserError("Announcement not found.");
    await db.announcement.deleteMany({ where: { id, companyId: s.companyId } });
    await audit(s, "DELETE", "Announcement", id, `Deleted announcement "${existing.title}"`);
    revalidatePath("/announcements");
    revalidatePath("/dashboard");
    return "Announcement deleted";
  });
}
