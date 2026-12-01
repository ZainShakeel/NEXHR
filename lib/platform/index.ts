/** Server-side helpers for the platform (super-admin) console. Never import from a client component. */
import crypto from "node:crypto";
import type { CompanyStatus, EmployeeStatus, SubscriptionStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { DEFAULT_TZ, dateOnly, dayOf, zonedTime } from "@/lib/dates";
import type { PlatformSession } from "@/lib/session";

export const PLATFORM_TZ = DEFAULT_TZ;
export const PAGE_SIZE = 25;
export const COMPANY_STATUSES: CompanyStatus[] = ["TRIAL", "ACTIVE", "SUSPENDED", "CANCELLED"];
export const SUBSCRIPTION_STATUSES: SubscriptionStatus[] = ["ACTIVE", "EXPIRED", "CANCELLED", "PENDING"];
/** Employees that count towards a plan's employee limit. */
export const HEADCOUNT_STATUSES: EmployeeStatus[] = ["PROBATION", "ACTIVE", "NOTICE_PERIOD"];

/** Audit entry written by a super admin. `companyId` is the tenant the action was about (null for platform-level events). */
export async function platformAudit(s: PlatformSession, action: string, entity: string, entityId: string | null, summary: string, companyId: string | null = null) {
  await db.auditLog
    .create({ data: { companyId, userId: s.userId, userName: `${s.name} (NexHR platform)`, action, entity, entityId, summary } })
    .catch((e) => console.error("[platform-audit]", e));
}

/** Readable temporary password (no look-alike characters), always containing a digit and a capital. */
export function tempPassword(length = 12): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const pick = (set: string) => set[crypto.randomInt(set.length)];
  let out = "";
  for (let i = 0; i < length - 2; i++) out += pick(alphabet);
  return `${out}${pick("ABCDEFGHJKLMNPQRSTUVWXYZ")}${pick("23456789")}`;
}

/** The last `n` calendar months (oldest first) in the platform timezone. */
export function lastMonths(n: number): { key: string; label: string; start: Date }[] {
  const now = dayOf(new Date(), PLATFORM_TZ);
  const out: { key: string; label: string; start: Date }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    out.push({
      key: monthKey(d),
      label: new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "short", year: "2-digit" }).format(d),
      start: zonedTime(dateOnly(d.getUTCFullYear(), d.getUTCMonth() + 1, 1), "00:00", PLATFORM_TZ),
    });
  }
  return out;
}
const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
/** "YYYY-MM" of the calendar month an instant falls in (platform timezone). */
export const monthKeyOf = (instant: Date) => monthKey(dayOf(instant, PLATFORM_TZ));

/** Whole days from now until `d` (negative when in the past). */
export const daysUntil = (d: Date) => Math.ceil((d.getTime() - Date.now()) / 86_400_000);

/** Parses ?page= into a 1-based page number. */
export const pageOf = (v: string | undefined) => Math.max(1, Math.floor(Number(v)) || 1);
