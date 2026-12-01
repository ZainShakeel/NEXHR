import { Check, CreditCard } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { dayOf, fmtDate, fmtDateTime } from "@/lib/dates";
import { cn, humanize, money, num } from "@/lib/format";
import { Badge, Card, DL, EmptyState, PageHeader, Progress, Section, StatusBadge, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { requestPlan } from "./actions";

export const metadata = { title: "Plan & billing" };

export default async function BillingPage() {
  const s = await requireAdmin();
  const tz = s.company.timezone;
  const [company, headcount, plans, subscriptions, requests] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: s.companyId }, include: { plan: true } }),
    db.employee.count({ where: { companyId: s.companyId, status: { in: ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] } } }),
    db.plan.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { priceMonthly: "asc" }] }),
    db.subscription.findMany({ where: { companyId: s.companyId }, include: { plan: { select: { name: true } } }, orderBy: { startDate: "desc" }, take: 50 }),
    db.auditLog.findMany({ where: { companyId: s.companyId, action: "PLAN_REQUEST" }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  const plan = company.plan;
  const limit = plan?.maxEmployees ?? 0;
  const usage = limit > 0 ? (headcount / limit) * 100 : 0;
  const now = new Date();
  const current = subscriptions.find((x) => x.status === "ACTIVE" && x.endDate >= now);
  const trialDays = company.trialEndsAt ? Math.ceil((company.trialEndsAt.getTime() - now.getTime()) / 86_400_000) : null;
  const lastRequest = requests[0];
  const requestedPlan = lastRequest ? plans.find((p) => p.id === lastRequest.entityId) : undefined;
  // A request is "open" until the company is actually moved to that plan.
  const openRequest = lastRequest && requestedPlan && requestedPlan.id !== company.planId ? lastRequest : null;

  return (
    <div className="space-y-5">
      <PageHeader title="Plan & billing" description="Your NexHR subscription, usage and payment history." />

      {openRequest && requestedPlan && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          A change to the <strong>{requestedPlan.name}</strong> plan was requested by {openRequest.userName ?? "an admin"} on {fmtDateTime(openRequest.createdAt, tz)}. Our team will contact the company owner to complete it.
        </div>
      )}

      <Section title="Current plan" actions={<StatusBadge status={company.status} />}>
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-2xl font-semibold tracking-tight text-ink">{plan?.name ?? "No plan selected"}</span>
              {plan && <span className="text-sm text-muted">{plan.priceMonthly > 0 ? `${money(plan.priceMonthly, plan.currency)} / month` : "Free"}</span>}
            </div>
            {plan?.description && <p className="mt-1 text-[13px] text-muted">{plan.description}</p>}
            <div className="mt-5">
              <div className="mb-1.5 flex items-baseline justify-between text-sm">
                <span className="font-medium text-ink">Active employees</span>
                <span className="text-muted"><span className="font-semibold text-ink tabular-nums">{num(headcount)}</span>{limit > 0 ? ` of ${num(limit)}` : ""}</span>
              </div>
              <Progress value={usage} tone={usage >= 100 ? "red" : usage >= 85 ? "amber" : "brand"} />
              <p className="mt-1.5 text-xs text-muted">
                {limit <= 0 ? "Choose a plan below to set your employee limit." : headcount >= limit ? "You have reached the employee limit of this plan. Upgrade to add more people." : `${num(limit - headcount)} more employee${limit - headcount === 1 ? "" : "s"} can be added on this plan.`}
              </p>
            </div>
          </div>
          <DL cols={2} items={[
            { label: "Account status", value: humanize(company.status) },
            { label: company.status === "TRIAL" ? "Trial ends" : "Trial ended", value: company.trialEndsAt ? `${fmtDate(dayOf(company.trialEndsAt, tz))}${company.status === "TRIAL" && trialDays !== null ? (trialDays > 0 ? ` (${trialDays} day${trialDays === 1 ? "" : "s"} left)` : " (expired)") : ""}` : null },
            { label: "Subscription", value: current ? `${current.plan.name} · ${humanize(current.cycle)}` : "No active subscription" },
            { label: "Current period", value: current ? `${fmtDate(dayOf(current.startDate, tz))} to ${fmtDate(dayOf(current.endDate, tz))}` : null },
            { label: "Renews / expires", value: current ? fmtDate(dayOf(current.endDate, tz)) : null },
            { label: "Customer since", value: fmtDate(dayOf(company.createdAt, tz)) },
          ]} />
        </div>
      </Section>

      <div>
        <h2 className="mb-3 text-[15px] font-semibold text-ink">Available plans</h2>
        {plans.length === 0 ? <Card><EmptyState icon={<CreditCard />} title="No plans are available right now" description="Please contact NexHR support to change your subscription." /></Card> : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {plans.map((p) => {
              const isCurrent = p.id === company.planId;
              const tooSmall = headcount > p.maxEmployees;
              const requested = openRequest && requestedPlan?.id === p.id;
              return (
                <Card key={p.id} className={cn("flex flex-col p-5", isCurrent && "border-brand-500 ring-1 ring-brand-500")}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-ink">{p.name}</h3>
                    {isCurrent ? <Badge tone="brand">Current plan</Badge> : requested ? <Badge tone="amber">Requested</Badge> : null}
                  </div>
                  {p.description && <p className="mt-1 text-[13px] text-muted">{p.description}</p>}
                  <div className="mt-4">
                    <span className="text-2xl font-semibold tracking-tight text-ink">{p.priceMonthly > 0 ? money(p.priceMonthly, p.currency) : "Free"}</span>
                    {p.priceMonthly > 0 && <span className="text-sm text-muted"> / month</span>}
                    {p.priceYearly > 0 && <div className="text-xs text-muted">or {money(p.priceYearly, p.currency)} billed yearly</div>}
                  </div>
                  <div className="mt-3 text-sm font-medium text-ink">Up to {num(p.maxEmployees)} employees</div>
                  <ul className="mt-3 flex-1 space-y-1.5">
                    {p.features.map((f) => <li key={f} className="flex items-start gap-2 text-[13px] text-muted"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" />{f}</li>)}
                  </ul>
                  <div className="mt-5">
                    {isCurrent ? <div className="text-center text-[13px] text-muted">You are on this plan</div>
                      : tooSmall ? <div className="text-center text-[13px] text-muted">Too small for your {num(headcount)} active employees</div>
                      : <ActionButton action={requestPlan.bind(null, p.id)} variant={requested ? "outline" : "primary"} size="md" className="w-full" disabled={!!requested}
                          confirm={`Request a change to the ${p.name} plan? Our team will contact the company owner to confirm payment before anything changes.`}>
                          {requested ? "Request sent" : plan && p.priceMonthly < plan.priceMonthly ? "Request downgrade" : "Request upgrade"}
                        </ActionButton>}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <Section title="Subscription & payment history" padded={false}>
        {subscriptions.length === 0 ? <EmptyState icon={<CreditCard />} title="No payments yet" description={company.status === "TRIAL" ? "You are on a free trial. Payments will be listed here once a plan is activated." : "Subscriptions and payments will be listed here."} /> : (
          <Table>
            <THead><tr><TH>Plan</TH><TH>Billing cycle</TH><TH>Period</TH><TH>Reference</TH><TH>Status</TH><TH className="text-right">Amount</TH></tr></THead>
            <TBody>
              {subscriptions.map((x) => (
                <TR key={x.id}>
                  <TD className="font-medium text-ink">{x.plan.name}{x.notes && <div className="text-xs font-normal text-muted">{x.notes}</div>}</TD>
                  <TD>{humanize(x.cycle)}</TD>
                  <TD className="whitespace-nowrap text-muted">{fmtDate(dayOf(x.startDate, tz))} to {fmtDate(dayOf(x.endDate, tz))}</TD>
                  <TD className="text-muted">{x.reference ?? "—"}</TD>
                  <TD><StatusBadge status={x.status === "ACTIVE" && x.endDate < now ? "EXPIRED" : x.status} /></TD>
                  <TD className="whitespace-nowrap text-right tabular-nums">{money(x.amount, x.currency)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>
    </div>
  );
}
