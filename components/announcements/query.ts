import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isAdmin } from "@/lib/permissions";
import type { Session } from "@/lib/session";

/**
 * Filter for announcements the session may read right now: published, not expired, and addressed to the
 * whole company or the user's own department (admins read every department).
 */
export async function visibleAnnouncementsWhere(s: Session, now = new Date()): Promise<Prisma.AnnouncementWhereInput> {
  const live: Prisma.AnnouncementWhereInput = {
    companyId: s.companyId,
    publishAt: { lte: now },
    AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }],
  };
  if (isAdmin(s)) return live;
  const me = s.employeeId ? await db.employee.findFirst({ where: { id: s.employeeId, companyId: s.companyId }, select: { departmentId: true } }) : null;
  return { ...live, OR: [{ departmentId: null }, ...(me?.departmentId ? [{ departmentId: me.departmentId }] : [])] };
}
