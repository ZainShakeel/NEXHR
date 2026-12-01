import Link from "next/link";
import { Bell } from "lucide-react";
import { requireSession } from "@/lib/session";
import { isAdmin, isManager } from "@/lib/permissions";
import { db } from "@/lib/db";
import { NAV } from "@/lib/nav";
import { fileUrl } from "@/lib/files";
import { humanize } from "@/lib/format";
import { Sidebar } from "@/components/shell/Sidebar";
import { UserMenu } from "@/components/shell/UserMenu";
import { Toaster } from "@/components/ui/client";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession();
  const [manager, unread, me] = await Promise.all([
    isManager(s),
    db.notification.count({ where: { userId: s.userId, readAt: null } }),
    s.employeeId ? db.employee.findUnique({ where: { id: s.employeeId }, select: { avatarFileId: true } }) : null,
  ]);
  const admin = isAdmin(s);
  const groups = NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => (i.for === "all" || (i.for === "admin" && admin) || (i.for === "manager" && (admin || manager || s.role === "MANAGER"))) && !(i.href === "/me" && !s.employeeId)),
  })).filter((g) => g.items.length);
  const trialDays = s.company.status === "TRIAL" ? await db.company.findUnique({ where: { id: s.companyId }, select: { trialEndsAt: true } }).then((c) => (c?.trialEndsAt ? Math.ceil((c.trialEndsAt.getTime() - Date.now()) / 86_400_000) : null)) : null;

  return (
    <Toaster>
      <div className="flex h-dvh overflow-hidden">
        <Sidebar groups={groups} companyName={s.company.name} logoUrl={s.company.logoUrl} />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print flex h-14 shrink-0 items-center justify-end gap-2 border-b border-line bg-white px-4 pl-14 lg:pl-4">
            {trialDays != null && admin && (
              <Link href="/settings/billing" className="mr-auto rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100">
                {trialDays > 0 ? `Free trial: ${trialDays} day${trialDays === 1 ? "" : "s"} left` : "Trial ended — choose a plan"}
              </Link>
            )}
            <Link href="/notifications" aria-label={`Notifications (${unread} unread)`} className="relative grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
              <Bell className="h-[18px] w-[18px]" />
              {unread > 0 && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">{unread > 99 ? "99+" : unread}</span>}
            </Link>
            <UserMenu name={s.name} roleLabel={s.role === "HR_ADMIN" ? "HR Admin" : humanize(s.role)} avatarUrl={fileUrl(me?.avatarFileId)} profileHref={s.employeeId ? "/me" : null} />
          </header>
          <main className="flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>
          </main>
        </div>
      </div>
    </Toaster>
  );
}
