import type { Prisma } from "@prisma/client";
import { addDays, parseDate, zonedTime } from "@/lib/dates";

export type AuditFilters = { q: string; user: string; entity: string; action: string; from: string; to: string };

/** Normalises the audit-log filters from the URL (shared by the page and the CSV export). */
export function auditFilters(sp: Record<string, string | undefined>): AuditFilters {
  const v = (k: string) => (sp[k] ?? "").trim().slice(0, 100);
  return { q: v("q"), user: v("user"), entity: v("entity"), action: v("action"), from: parseDate(sp.from) ? sp.from!.slice(0, 10) : "", to: parseDate(sp.to) ? sp.to!.slice(0, 10) : "" };
}

/** Always scoped to the company; date bounds are whole days in the company timezone. */
export function auditWhere(companyId: string, f: AuditFilters, tz: string): Prisma.AuditLogWhereInput {
  const from = parseDate(f.from), to = parseDate(f.to);
  return {
    companyId,
    ...(f.user === "system" ? { userId: null } : f.user ? { userId: f.user } : {}),
    ...(f.entity ? { entity: f.entity } : {}),
    ...(f.action ? { action: f.action } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: zonedTime(from, "00:00", tz) } : {}), ...(to ? { lt: zonedTime(addDays(to, 1), "00:00", tz) } : {}) } } : {}),
    ...(f.q ? { OR: [{ summary: { contains: f.q, mode: "insensitive" } }, { userName: { contains: f.q, mode: "insensitive" } }, { entity: { contains: f.q, mode: "insensitive" } }] } : {}),
  };
}
