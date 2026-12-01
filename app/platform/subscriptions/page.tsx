import Link from "next/link";
import { CreditCard, Download } from "lucide-react";
import { db } from "@/lib/db";
import { requirePlatform } from "@/lib/session";
import { dayOf, fmtDate } from "@/lib/dates";
import { humanize, money, num, round2 } from "@/lib/format";
import { Button, EmptyState, Field, FilterBar, Input, LinkButton, PageHeader, Section, StatCard, StatusBadge, Table, TBody, TD, TH, THead, TR, buttonClass } from "@/components/ui";
import { ActionButton, AutoSubmitSelect } from "@/components/ui/client";
import { Pager } from "@/components/platform/Pager";
import { PAGE_SIZE, PLATFORM_TZ, SUBSCRIPTION_STATUSES, pageOf } from "@/lib/platform";
import { subscriptionFilters } from "@/lib/platform/subscriptions";
import { cancelSubscription } from "../actions";

export const metadata = { title: "Subscriptions" };

export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePlatform();
  const sp = await searchParams;
  const { filters, where } = subscriptionFilters(sp);
  const page = pageOf(sp.page);

  const [total, rows, plans, sums, paidCount] = await Promise.all([
    db.subscription.count({ where }),
    db.subscription.findMany({
      where, orderBy: [{ startDate: "desc" }, { createdAt: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      include: { plan: { select: { name: true } }, company: { select: { id: true, name: true, status: true } } },
    }),
    db.plan.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    db.subscription.groupBy({ by: ["currency"], where: { AND: [where, { amount: { gt: 0 }, status: { not: "CANCELLED" } }] }, _sum: { amount: true }, _count: { _all: true } }),
    db.subscription.count({ where: { AND: [where, { amount: { gt: 0 } }] } }),
  ]);
  const filtered = Boolean(filters.status || filters.planId || filters.from || filters.to || filters.type !== "all");
  const query = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "page") as [string, string][]).toString();
  const collected = sums.length === 0 ? money(0) : sums.map((x) => money(round2(x._sum.amount ?? 0), x.currency)).join(" + ");

  return (
    <>
      <PageHeader title="Subscriptions" description="Every trial and recorded payment across all companies."
        actions={<a href={`/platform/subscriptions/export${query ? `?${query}` : ""}`} download className={buttonClass("outline")}><Download className="h-4 w-4" />Export CSV</a>} />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label={filtered ? "Matching subscriptions" : "Subscriptions"} value={num(total)} hint="Trials and paid periods" icon={<CreditCard />} />
        <StatCard label="Paid periods" value={num(paidCount)} hint="With an amount above zero" tone="green" />
        <div className="col-span-2 lg:col-span-1"><StatCard label="Total recorded" value={collected} hint="Excludes cancelled subscriptions" tone="purple" /></div>
      </div>

      <FilterBar>
        <AutoSubmitSelect name="status" defaultValue={filters.status ?? ""} aria-label="Status">
          <option value="">All statuses</option>
          {SUBSCRIPTION_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="plan" defaultValue={filters.planId ?? ""} aria-label="Plan">
          <option value="">All plans</option>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="type" defaultValue={filters.type} aria-label="Type">
          <option value="all">Paid and trial</option>
          <option value="paid">Paid only</option>
          <option value="trial">Trials only</option>
        </AutoSubmitSelect>
        <Field label="Starts from" className="w-40"><Input type="date" name="from" defaultValue={filters.from} /></Field>
        <Field label="Starts until" className="w-40"><Input type="date" name="to" defaultValue={filters.to} /></Field>
        <Button type="submit" variant="outline">Apply</Button>
        {filtered && <LinkButton href="/platform/subscriptions" variant="ghost">Clear</LinkButton>}
      </FilterBar>

      <Section padded={false}>
        {rows.length === 0 ? (
          <EmptyState icon={<CreditCard />} title={filtered ? "No subscriptions match these filters" : "No subscriptions yet"} description={filtered ? "Change the filters or clear them." : "Trials appear when a company signs up; payments are recorded from a company page."} />
        ) : (
          <>
            <Table>
              <THead><TR><TH>Company</TH><TH>Plan</TH><TH>Cycle</TH><TH className="text-right">Amount</TH><TH>Period</TH><TH>Status</TH><TH>Reference</TH><TH /></TR></THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.id}>
                    <TD><Link href={`/platform/companies/${r.company.id}`} className="font-medium text-ink hover:text-brand-700">{r.company.name}</Link><div className="text-xs text-muted">{humanize(r.company.status)}</div></TD>
                    <TD className="whitespace-nowrap">{r.plan.name}</TD>
                    <TD>{humanize(r.cycle)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{r.amount > 0 ? money(r.amount, r.currency) : <span className="text-muted">Free</span>}</TD>
                    <TD className="whitespace-nowrap">{fmtDate(dayOf(r.startDate, PLATFORM_TZ))} to {fmtDate(dayOf(r.endDate, PLATFORM_TZ))}</TD>
                    <TD><StatusBadge status={r.status} /></TD>
                    <TD className="max-w-[200px] truncate" >{r.reference ?? <span className="text-muted">—</span>}{r.notes && <div className="truncate text-xs text-muted">{r.notes}</div>}</TD>
                    <TD className="text-right">
                      {(r.status === "ACTIVE" || r.status === "PENDING") && r.cycle !== "TRIAL" && (
                        <ActionButton variant="ghost" action={cancelSubscription.bind(null, r.id)} confirm={`Cancel this ${r.plan.name} subscription of ${r.company.name}? The company status is not changed.`}>Cancel</ActionButton>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pager base="/platform/subscriptions" page={page} pageSize={PAGE_SIZE} total={total} params={sp} />
          </>
        )}
      </Section>
    </>
  );
}
