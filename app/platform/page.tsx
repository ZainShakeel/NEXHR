import Link from "next/link";
import { Building2, CircleCheck, Hourglass, Inbox, PauseCircle, TrendingUp, UserPlus, Users } from "lucide-react";
import { db } from "@/lib/db";
import { requirePlatform } from "@/lib/session";
import { dayOf, fmtDate, fmtDateTime, timeAgo } from "@/lib/dates";
import { money, num, round2 } from "@/lib/format";
import { EmptyState, LinkButton, PageHeader, Section, StatCard, StatusBadge, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { PlanChart, RevenueChart, SignupsChart } from "@/components/platform/Charts";
import { HEADCOUNT_STATUSES, PLATFORM_TZ, daysUntil, lastMonths, monthKeyOf } from "@/lib/platform";
import { monthlyEquivalent } from "@/lib/platform/billing";

export const metadata = { title: "Dashboard" };

export default async function PlatformDashboard() {
  await requirePlatform();
  const now = new Date();
  const months = lastMonths(12);
  const windowStart = months[0].start;
  const monthStart = months[months.length - 1].start;
  const in7Days = new Date(now.getTime() + 7 * 86_400_000);

  const [byStatus, employees, runningSubs, trialsEnding, signupsThisMonth, signupDates, byPlan, plans, payments, recent, requests] = await Promise.all([
    db.company.groupBy({ by: ["status"], _count: { _all: true } }),
    db.employee.count({ where: { status: { in: HEADCOUNT_STATUSES } } }),
    db.subscription.findMany({ where: { status: "ACTIVE", amount: { gt: 0 }, cycle: { not: "TRIAL" }, startDate: { lte: now }, endDate: { gte: now } }, select: { amount: true, cycle: true } }),
    db.company.findMany({ where: { status: "TRIAL", trialEndsAt: { gte: now, lte: in7Days } }, orderBy: { trialEndsAt: "asc" }, select: { id: true, name: true, trialEndsAt: true, email: true, plan: { select: { name: true } } } }),
    db.company.count({ where: { createdAt: { gte: monthStart } } }),
    db.company.findMany({ where: { createdAt: { gte: windowStart } }, select: { createdAt: true } }),
    db.company.groupBy({ by: ["planId"], _count: { _all: true } }),
    db.plan.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true, currency: true } }),
    db.subscription.findMany({ where: { amount: { gt: 0 }, status: { in: ["ACTIVE", "EXPIRED"] }, startDate: { gte: windowStart } }, select: { amount: true, startDate: true } }),
    db.company.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { id: true, name: true, status: true, createdAt: true, email: true, plan: { select: { name: true } } } }),
    db.auditLog.findMany({ where: { action: "PLAN_REQUEST" }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, summary: true, userName: true, createdAt: true, company: { select: { id: true, name: true } } } }),
  ]);

  const count = (st: string) => byStatus.find((b) => b.status === st)?._count._all ?? 0;
  const total = byStatus.reduce((a, b) => a + b._count._all, 0);
  const currency = plans[0]?.currency ?? "PKR";
  const mrr = round2(runningSubs.reduce((a, sub) => a + monthlyEquivalent(sub), 0));

  const signupMap = new Map<string, number>();
  for (const c of signupDates) signupMap.set(monthKeyOf(c.createdAt), (signupMap.get(monthKeyOf(c.createdAt)) ?? 0) + 1);
  const revenueMap = new Map<string, number>();
  for (const p of payments) revenueMap.set(monthKeyOf(p.startDate), (revenueMap.get(monthKeyOf(p.startDate)) ?? 0) + p.amount);
  const signupSeries = months.map((m) => ({ label: m.label, count: signupMap.get(m.key) ?? 0 }));
  const revenueSeries = months.map((m) => ({ label: m.label, amount: round2(revenueMap.get(m.key) ?? 0) }));
  const planSeries = byPlan
    .map((b) => ({ name: plans.find((p) => p.id === b.planId)?.name ?? "No plan", count: b._count._all }))
    .sort((a, b) => b.count - a.count);

  return (
    <>
      <PageHeader title="Platform dashboard" description="Every NexHR workspace at a glance." actions={<LinkButton href="/platform/companies">Manage companies</LinkButton>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Companies" value={num(total)} hint={`${count("CANCELLED")} cancelled`} icon={<Building2 />} href="/platform/companies" />
        <StatCard label="Active" value={num(count("ACTIVE"))} hint="Paying or activated" icon={<CircleCheck />} tone="green" href="/platform/companies?status=ACTIVE" />
        <StatCard label="On trial" value={num(count("TRIAL"))} hint={`${trialsEnding.length} ending in 7 days`} icon={<Hourglass />} tone="amber" href="/platform/companies?status=TRIAL" />
        <StatCard label="Suspended" value={num(count("SUSPENDED"))} hint="Sign-in blocked" icon={<PauseCircle />} tone="red" href="/platform/companies?status=SUSPENDED" />
        <StatCard label="Employees" value={num(employees)} hint="Current staff across all tenants" icon={<Users />} tone="blue" />
        <StatCard label="MRR" value={money(mrr, currency)} hint={`${runningSubs.length} running paid subscription${runningSubs.length === 1 ? "" : "s"}`} icon={<TrendingUp />} href="/platform/subscriptions?status=ACTIVE" />
        <StatCard label="Trials ending soon" value={num(trialsEnding.length)} hint="Within the next 7 days" icon={<Hourglass />} tone="amber" />
        <StatCard label="New sign-ups" value={num(signupsThisMonth)} hint="This month" icon={<UserPlus />} tone="purple" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Section title="Sign-ups per month" description="New workspaces, last 12 months">
          {signupDates.length === 0 ? <EmptyState title="No sign-ups in the last 12 months" /> : <SignupsChart data={signupSeries} />}
        </Section>
        <Section title="Revenue per month" description="Recorded subscription payments by period start, last 12 months">
          {payments.length === 0 ? <EmptyState title="No payments recorded yet" description="Record a subscription payment from a company page." /> : <RevenueChart data={revenueSeries} currency={currency} />}
        </Section>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Section title="Companies by plan">
          {planSeries.length === 0 ? <EmptyState title="No companies yet" /> : <PlanChart data={planSeries} />}
        </Section>

        <Section title="Trials expiring soon" description="Next 7 days" padded={false} className="xl:col-span-2">
          {trialsEnding.length === 0 ? <EmptyState icon={<Hourglass />} title="No trials end this week" /> : (
            <Table>
              <THead><TR><TH>Company</TH><TH>Plan</TH><TH>Ends</TH><TH>Days left</TH></TR></THead>
              <TBody>
                {trialsEnding.map((c) => (
                  <TR key={c.id}>
                    <TD><Link href={`/platform/companies/${c.id}`} className="font-medium text-ink hover:text-brand-700">{c.name}</Link><div className="text-xs text-muted">{c.email ?? "No e-mail"}</div></TD>
                    <TD>{c.plan?.name ?? "No plan"}</TD>
                    <TD className="whitespace-nowrap">{fmtDate(dayOf(c.trialEndsAt!, PLATFORM_TZ))}</TD>
                    <TD className="tabular-nums">{Math.max(0, daysUntil(c.trialEndsAt!))}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Section title="Recent sign-ups" padded={false} actions={<Link href="/platform/companies" className="text-[13px] font-medium text-brand-700 hover:underline">All companies</Link>}>
          {recent.length === 0 ? <EmptyState icon={<Building2 />} title="No companies yet" description="New workspaces appear here as soon as someone signs up." /> : (
            <Table>
              <THead><TR><TH>Company</TH><TH>Plan</TH><TH>Status</TH><TH>Signed up</TH></TR></THead>
              <TBody>
                {recent.map((c) => (
                  <TR key={c.id}>
                    <TD><Link href={`/platform/companies/${c.id}`} className="font-medium text-ink hover:text-brand-700">{c.name}</Link><div className="text-xs text-muted">{c.email ?? "No e-mail"}</div></TD>
                    <TD>{c.plan?.name ?? "No plan"}</TD>
                    <TD><StatusBadge status={c.status} /></TD>
                    <TD className="whitespace-nowrap text-muted">{timeAgo(c.createdAt)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>

        <Section title="Upgrade requests" description="Plan requests sent from tenant billing pages" padded={false}>
          {requests.length === 0 ? <EmptyState icon={<Inbox />} title="No upgrade requests" description="When a customer asks for a plan from Settings, the request shows up here." /> : (
            <ul className="divide-y divide-line">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-3">
                  <div className="min-w-0">
                    {r.company ? <Link href={`/platform/companies/${r.company.id}`} className="font-medium text-ink hover:text-brand-700">{r.company.name}</Link> : <span className="font-medium text-ink">Unknown company</span>}
                    <p className="text-[13px] text-muted">{r.summary}</p>
                    <p className="text-xs text-muted">{r.userName ?? "Someone"} · {fmtDateTime(r.createdAt, PLATFORM_TZ)}</p>
                  </div>
                  {r.company && <LinkButton href={`/platform/companies/${r.company.id}`} variant="outline" size="sm">Open</LinkButton>}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
