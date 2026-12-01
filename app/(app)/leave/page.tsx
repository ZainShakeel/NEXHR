import { Settings } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { getTeamIds, isAdmin, isManager } from "@/lib/permissions";
import { LinkButton, PageHeader, Tabs } from "@/components/ui";
import { getLeaveContext, leaveYearLabel } from "@/lib/leave/balances";
import type { LeaveCtx, SearchParams } from "@/lib/leave/queries";
import { ApplyLeaveButton } from "@/components/leave/ApplyLeaveButton";
import { MyLeaveTab } from "./_tabs/MyLeaveTab";
import { TeamTab } from "./_tabs/TeamTab";
import { AllRequestsTab } from "./_tabs/AllRequestsTab";
import { BalancesTab } from "./_tabs/BalancesTab";
import { CalendarTab } from "./_tabs/CalendarTab";

export const metadata = { title: "Leave" };

export default async function LeavePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const [manager, lc] = await Promise.all([admin ? false : isManager(s), getLeaveContext(s.companyId, s.company.timezone)]);
  const approver = admin || manager;

  let pendingCount = 0;
  if (approver) {
    const teamIds = admin ? null : await getTeamIds(s);
    pendingCount = await db.leaveRequest.count({ where: { companyId: s.companyId, status: "PENDING", ...(teamIds ? { employeeId: { in: teamIds } } : {}) } });
  }

  const tabs: { key: string; label: string; count?: number }[] = [];
  if (s.employeeId) tabs.push({ key: "mine", label: "My leave" });
  if (approver) tabs.push({ key: "team", label: "Team", count: pendingCount });
  if (admin) tabs.push({ key: "all", label: "All requests" }, { key: "balances", label: "Balances" });
  tabs.push({ key: "calendar", label: "Calendar" });
  const tab = tabs.some((t) => t.key === sp.tab) ? sp.tab! : tabs[0].key;

  const ctx: LeaveCtx = { s, sp, admin, startMonth: lc.startMonth, year: lc.year, today: lc.today };

  return (
    <>
      <PageHeader
        title="Leave"
        description={`Leave year ${leaveYearLabel(lc.year, lc.startMonth)}`}
        actions={
          <>
            {admin && <LinkButton href="/settings/leave" variant="ghost"><Settings className="h-4 w-4" />Leave policies</LinkButton>}
            {admin && <ApplyLeaveButton s={s} today={lc.today} onBehalf />}
            <ApplyLeaveButton s={s} today={lc.today} />
          </>
        }
      />
      <Tabs base="/leave" active={tab} tabs={tabs} />
      {tab === "mine" && <MyLeaveTab ctx={ctx} />}
      {tab === "team" && <TeamTab ctx={ctx} />}
      {tab === "all" && <AllRequestsTab ctx={ctx} />}
      {tab === "balances" && <BalancesTab ctx={ctx} />}
      {tab === "calendar" && <CalendarTab ctx={ctx} />}
    </>
  );
}
