import { db } from "./db";
import type { Session } from "./session";

type Note = { title: string; body?: string; link?: string; type?: "INFO" | "SUCCESS" | "WARNING" | "ACTION" };

/** In-app notification for specific users. */
export async function notifyUsers(userIds: (string | null | undefined)[], n: Note) {
  const ids = [...new Set(userIds.filter(Boolean) as string[])];
  if (!ids.length) return;
  await db.notification.createMany({ data: ids.map((userId) => ({ userId, title: n.title, body: n.body, link: n.link, type: n.type ?? "INFO" })) });
}
/** In-app notification for employees (by employee id). */
export async function notifyEmployees(employeeIds: (string | null | undefined)[], n: Note) {
  const ids = [...new Set(employeeIds.filter(Boolean) as string[])];
  if (!ids.length) return;
  const emps = await db.employee.findMany({ where: { id: { in: ids } }, select: { userId: true } });
  await notifyUsers(emps.map((e) => e.userId), n);
}
/** Notify every OWNER / HR_ADMIN of a company. */
export async function notifyAdmins(companyId: string, n: Note, exceptUserId?: string) {
  const users = await db.user.findMany({ where: { companyId, isActive: true, role: { in: ["OWNER", "HR_ADMIN"] } }, select: { id: true } });
  await notifyUsers(users.map((u) => u.id).filter((id) => id !== exceptUserId), n);
}
/** Notify the employee's manager; falls back to the HR admins when there is none. */
export async function notifyApprovers(companyId: string, employeeId: string, n: Note) {
  const e = await db.employee.findUnique({ where: { id: employeeId }, select: { manager: { select: { userId: true } } } });
  if (e?.manager?.userId) await notifyUsers([e.manager.userId], n);
  await notifyAdmins(companyId, n);
}

/** Audit trail entry. Call after every create/update/delete/approve that matters. */
export async function audit(s: Pick<Session, "userId" | "name" | "companyId"> | null, action: string, entity: string, entityId: string | null, summary: string, companyId?: string) {
  await db.auditLog.create({
    data: { companyId: s?.companyId ?? companyId ?? null, userId: s?.userId ?? null, userName: s?.name ?? "System", action, entity, entityId, summary },
  }).catch((e) => console.error("[audit]", e));
}

/** Sends through Resend when RESEND_API_KEY is set; otherwise stores the mail in the Email log. Never throws. */
export async function sendMail(opts: { to: string; subject: string; text: string; companyId?: string | null }) {
  let status = "LOGGED", error: string | null = null;
  const key = process.env.RESEND_API_KEY;
  if (key) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: process.env.EMAIL_FROM || "NexHR <onboarding@resend.dev>", to: [opts.to], subject: opts.subject, text: opts.text }),
      });
      status = res.ok ? "SENT" : "FAILED";
      if (!res.ok) error = (await res.text()).slice(0, 500);
    } catch (e) { status = "FAILED"; error = String(e).slice(0, 500); }
  }
  await db.emailLog.create({ data: { companyId: opts.companyId ?? null, to: opts.to, subject: opts.subject, body: opts.text, status, error } }).catch(() => {});
}
export const appUrl = (path = "") => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "") + path;
