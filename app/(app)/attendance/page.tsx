import { Clock } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { getTeamIds, isAdmin } from "@/lib/permissions";
import { Card, EmptyState, PageHeader, Tabs } from "@/components/ui";
import { MyTab } from "./_tabs/MyTab";
import { TeamTab } from "./_tabs/TeamTab";
import { DailyTab } from "./_tabs/DailyTab";
import { SheetTab } from "./_tabs/SheetTab";
import { RequestsTab } from "./_tabs/RequestsTab";
import { OvertimeTab } from "./_tabs/OvertimeTab";

export const metadata = { title: "Attendance" };

export default async function AttendancePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  // Managers work with their reporting line; admins with the whole company (teamIds = null).
  const teamIds = admin ? null : await getTeamIds(s);
  const manager = !admin && !!teamIds && teamIds.length > 0;

  const pending = admin || manager
    ? await db.attendanceRequest.count({ where: { companyId: s.companyId, status: "PENDING", ...(admin ? {} : { employeeId: { in: teamIds! } }) } })
    : 0;

  const tabs: { key: string; label: string; count?: number }[] = [];
  if (s.employeeId) tabs.push({ key: "my", label: "My attendance" });
  if (admin || manager) tabs.push({ key: "team", label: "Team", count: manager ? pending : undefined });
  if (admin) tabs.push({ key: "daily", label: "Daily log" });
  if (admin || manager) tabs.push({ key: "sheet", label: "Monthly sheet" });
  if (admin) tabs.push({ key: "requests", label: "Requests", count: pending }, { key: "overtime", label: "Overtime" });

  if (tabs.length === 0) {
    return (<>
      <PageHeader title="Attendance" />
      <Card><EmptyState icon={<Clock />} title="No employee profile" description="Your account is not linked to an employee record, so there is no attendance to show. Ask HR to link your profile." /></Card>
    </>);
  }
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0].key;
  const scope = admin ? null : teamIds ?? [];

  return (<>
    <PageHeader title="Attendance" description={admin ? "Punches, daily log, monthly sheet, corrections and overtime" : manager ? "Your attendance and your team's" : "Check in, check out and review your month"} />
    <Tabs base="/attendance" active={tab} tabs={tabs} />
    {tab === "my" && <MyTab s={s} sp={sp} />}
    {tab === "team" && <TeamTab s={s} sp={sp} teamIds={scope} />}
    {tab === "daily" && <DailyTab s={s} sp={sp} />}
    {tab === "sheet" && <SheetTab s={s} sp={sp} teamIds={scope} />}
    {tab === "requests" && <RequestsTab s={s} sp={sp} />}
    {tab === "overtime" && <OvertimeTab s={s} sp={sp} />}
  </>);
}
