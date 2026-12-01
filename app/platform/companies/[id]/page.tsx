import { notFound } from "next/navigation";
import { Banknote, CalendarPlus, HardDrive, History, Layers, Trash2, UserCog, Users } from "lucide-react";
import { db } from "@/lib/db";
import { requirePlatform } from "@/lib/session";
import { dayOf, fmtDate, fmtDateTime, today, ymd } from "@/lib/dates";
import { humanize, money, num } from "@/lib/format";
import { Badge, Button, DL, EmptyState, Field, Input, PageHeader, Progress, Section, Select, StatCard, StatusBadge, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { PaymentForm, ResetOwnerPassword } from "@/components/platform/CompanyForms";
import { HEADCOUNT_STATUSES, PLATFORM_TZ, daysUntil } from "@/lib/platform";
import { formatBytes } from "@/lib/platform/billing";
import { cancelSubscription, changePlan, deleteCompany, extendTrial, recordPayment, resetOwnerPassword, setCompanyStatus } from "../../actions";

export const metadata = { title: "Company" };

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatform();
  const { id } = await params;
  const company = await db.company.findUnique({ where: { id }, include: { plan: true } });
  if (!company) notFound();

  const [headcount, employeesTotal, usersTotal, lastLogin, payrollRuns, storage, admins, subscriptions, plans, activity] = await Promise.all([
    db.employee.count({ where: { companyId: id, status: { in: HEADCOUNT_STATUSES } } }),
    db.employee.count({ where: { companyId: id } }),
    db.user.count({ where: { companyId: id } }),
    db.user.aggregate({ where: { companyId: id }, _max: { lastLoginAt: true } }),
    db.payrollRun.count({ where: { companyId: id } }),
    db.storedFile.aggregate({ where: { companyId: id }, _sum: { size: true }, _count: { _all: true } }),
    db.user.findMany({ where: { companyId: id, role: { in: ["OWNER", "HR_ADMIN"] } }, orderBy: [{ role: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, email: true, role: true, isActive: true, lastLoginAt: true, mustChangePassword: true } }),
    db.subscription.findMany({ where: { companyId: id }, orderBy: { startDate: "desc" }, include: { plan: { select: { name: true } } } }),
    db.plan.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true, priceMonthly: true, priceYearly: true, currency: true, isActive: true, maxEmployees: true } }),
    db.auditLog.findMany({ where: { companyId: id }, orderBy: { createdAt: "desc" }, take: 12, select: { id: true, action: true, summary: true, userName: true, createdAt: true } }),
  ]);

  const tz = company.timezone;
  const now = new Date();
  const owner = admins.find((u) => u.role === "OWNER");
  const limit = company.plan?.maxEmployees ?? null;
  const pct = limit ? (headcount / limit) * 100 : 0;
  const paid = subscriptions.find((s) => s.status === "ACTIVE" && s.cycle !== "TRIAL" && s.endDate >= now);
  const trialLeft = company.trialEndsAt ? daysUntil(company.trialEndsAt) : null;
  const blocked = company.status === "SUSPENDED" || company.status === "CANCELLED";

  return (
    <>
      <PageHeader back={{ href: "/platform/companies", label: "Companies" }}
        title={<span className="flex flex-wrap items-center gap-2.5">{company.name}<StatusBadge status={company.status} /></span>}
        description={`${company.slug} · signed up ${fmtDate(dayOf(company.createdAt, PLATFORM_TZ))}`}
        actions={
          <>
            {plans.length > 0 && (
              <Modal trigger={<Button><Banknote className="h-4 w-4" />Record payment</Button>} title="Record subscription payment" description={`Activates ${company.name} for the paid period.`} size="lg">
                <PaymentForm action={recordPayment.bind(null, id)} plans={plans} defaultPlanId={company.planId} defaultStart={ymd(paid ? dayOf(paid.endDate, tz) : today(tz))} />
              </Modal>
            )}
            {plans.length > 0 && (
              <Modal trigger={<Button variant="outline"><Layers className="h-4 w-4" />Change plan</Button>} title="Change plan" description="Changes the employee limit and features immediately. No payment is recorded." size="sm">
                <ActionForm action={changePlan.bind(null, id)} submitLabel="Change plan">
                  <Field label="Plan" required>
                    <Select name="planId" defaultValue={company.planId ?? plans[0].id} required>
                      {plans.map((p) => <option key={p.id} value={p.id}>{p.name} (up to {p.maxEmployees} employees){p.isActive ? "" : " (inactive)"}</option>)}
                    </Select>
                  </Field>
                </ActionForm>
              </Modal>
            )}
            {company.status === "TRIAL" && (
              <Modal trigger={<Button variant="outline"><CalendarPlus className="h-4 w-4" />Extend trial</Button>} title="Extend trial" description={company.trialEndsAt ? `The trial currently ${company.trialEndsAt < now ? "ended" : "ends"} on ${fmtDate(dayOf(company.trialEndsAt, tz))}.` : undefined} size="sm">
                <ActionForm action={extendTrial.bind(null, id)} submitLabel="Extend trial">
                  <Field label="Extra days" required hint="Added to the current end date, or to today if the trial has already ended.">
                    <Input name="days" type="number" min={1} max={365} defaultValue={7} required />
                  </Field>
                </ActionForm>
              </Modal>
            )}
            {company.status === "TRIAL" && <ActionButton size="md" action={setCompanyStatus.bind(null, id, "ACTIVE")} confirm={`Mark ${company.name} as active without recording a payment?`}>Activate</ActionButton>}
            {blocked && <ActionButton size="md" variant="primary" action={setCompanyStatus.bind(null, id, "ACTIVE")} confirm={`Re-activate ${company.name}? Its users will be able to sign in again.`}>Re-activate</ActionButton>}
            {!blocked && <ActionButton size="md" action={setCompanyStatus.bind(null, id, "SUSPENDED")} confirm={`Suspend ${company.name}? Nobody in this company will be able to sign in until it is re-activated.`}>Suspend</ActionButton>}
            {company.status !== "CANCELLED" && <ActionButton size="md" variant="ghost" action={setCompanyStatus.bind(null, id, "CANCELLED")} confirm={`Cancel ${company.name}? Sign-in is blocked and running subscriptions are cancelled. Data is kept until the company is deleted.`}>Cancel</ActionButton>}
          </>
        } />

      {blocked && (
        <div role="status" className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          This workspace is {company.status.toLowerCase()}: its users are redirected to the suspended page when they sign in.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Employees" value={limit ? `${num(headcount)} / ${num(limit)}` : num(headcount)} hint={`${num(employeesTotal)} records including exited`} icon={<Users />} tone={pct > 100 ? "red" : pct >= 85 ? "amber" : "brand"} />
        <StatCard label="User accounts" value={num(usersTotal)} hint={lastLogin._max.lastLoginAt ? `Last sign-in ${fmtDateTime(lastLogin._max.lastLoginAt, PLATFORM_TZ)}` : "Nobody has signed in yet"} icon={<UserCog />} tone="blue" />
        <StatCard label="Payroll runs" value={num(payrollRuns)} hint="All time" icon={<Banknote />} tone="purple" />
        <StatCard label="Storage used" value={formatBytes(storage._sum.size)} hint={`${num(storage._count._all)} file${storage._count._all === 1 ? "" : "s"}`} icon={<HardDrive />} tone="gray" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Section title="Profile" className="xl:col-span-2">
          <DL cols={3} items={[
            { label: "Plan", value: company.plan ? `${company.plan.name} (${company.plan.code})` : "No plan" },
            { label: "Employee limit", value: limit ? (
              <span className="block max-w-[180px]"><span className="mb-1 block tabular-nums">{headcount} of {limit} used</span><Progress value={pct} tone={pct > 100 ? "red" : pct >= 85 ? "amber" : "brand"} /></span>
            ) : "No limit set" },
            { label: company.status === "TRIAL" ? "Trial ends" : "Trial end date", value: company.trialEndsAt ? `${fmtDate(dayOf(company.trialEndsAt, tz))}${company.status === "TRIAL" && trialLeft !== null ? (trialLeft > 0 ? ` (${trialLeft} day${trialLeft === 1 ? "" : "s"} left)` : " (ended)") : ""}` : null },
            { label: "Paid until", value: paid ? `${fmtDate(dayOf(paid.endDate, tz))} · ${paid.plan.name} ${paid.cycle.toLowerCase()}` : "No running paid subscription" },
            { label: "Company e-mail", value: company.email },
            { label: "Phone", value: company.phone },
            { label: "City", value: [company.city, company.country].filter(Boolean).join(", ") },
            { label: "Industry", value: company.industry },
            { label: "Size", value: company.size },
            { label: "NTN", value: company.ntn },
            { label: "Timezone / currency", value: `${company.timezone} · ${company.currency}` },
            { label: "Website", value: company.website },
          ]} />
        </Section>

        <Section title="Owner access" description={owner ? owner.email : "No owner account"}>
          {owner ? (
            <>
              <p className="mb-3 text-[13px] text-muted">Creates a temporary password for the owner. It is shown once here and must be changed at the next sign-in.</p>
              <ResetOwnerPassword action={resetOwnerPassword.bind(null, id)} ownerEmail={owner.email} />
            </>
          ) : <p className="text-sm text-muted">This company has no owner account, so there is no password to reset.</p>}
        </Section>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Section title="Owner and admin users" padded={false}>
          {admins.length === 0 ? <EmptyState icon={<UserCog />} title="No owner or HR admin accounts" /> : (
            <Table>
              <THead><TR><TH>User</TH><TH>Role</TH><TH>Status</TH><TH>Last sign-in</TH></TR></THead>
              <TBody>
                {admins.map((u) => (
                  <TR key={u.id}>
                    <TD><div className="font-medium text-ink">{u.name}</div><div className="text-xs text-muted">{u.email}</div></TD>
                    <TD><Badge tone={u.role === "OWNER" ? "brand" : "blue"}>{u.role === "HR_ADMIN" ? "HR admin" : "Owner"}</Badge></TD>
                    <TD>{u.isActive ? <StatusBadge status="ACTIVE" /> : <Badge tone="gray">Deactivated</Badge>}{u.mustChangePassword && <div className="mt-1 text-xs text-muted">Must change password</div>}</TD>
                    <TD className="whitespace-nowrap text-muted">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt, PLATFORM_TZ) : "Never"}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>

        <Section title="Recent activity" description="Latest audit events in this workspace" padded={false}>
          {activity.length === 0 ? <EmptyState icon={<History />} title="No activity recorded yet" /> : (
            <ul className="max-h-[360px] divide-y divide-line overflow-y-auto">
              {activity.map((a) => (
                <li key={a.id} className="px-5 py-2.5">
                  <div className="flex flex-wrap items-center gap-2"><Badge tone="gray">{humanize(a.action)}</Badge><span className="text-xs text-muted">{a.userName ?? "System"} · {fmtDateTime(a.createdAt, PLATFORM_TZ)}</span></div>
                  <p className="mt-0.5 text-[13px] text-ink">{a.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <Section title="Subscription history" description="Trials and recorded payments" padded={false} className="mt-6">
        {subscriptions.length === 0 ? <EmptyState icon={<Banknote />} title="No subscriptions yet" description="Record a payment to start a paid period." /> : (
          <Table>
            <THead><TR><TH>Plan</TH><TH>Cycle</TH><TH>Amount</TH><TH>Period</TH><TH>Status</TH><TH>Reference</TH><TH>Notes</TH><TH /></TR></THead>
            <TBody>
              {subscriptions.map((s) => (
                <TR key={s.id}>
                  <TD className="whitespace-nowrap font-medium text-ink">{s.plan.name}</TD>
                  <TD>{humanize(s.cycle)}</TD>
                  <TD className="whitespace-nowrap tabular-nums">{s.amount > 0 ? money(s.amount, s.currency) : "Free"}</TD>
                  <TD className="whitespace-nowrap">{fmtDate(dayOf(s.startDate, tz))} to {fmtDate(dayOf(s.endDate, tz))}</TD>
                  <TD><StatusBadge status={s.status} /></TD>
                  <TD className="max-w-[160px] truncate">{s.reference ?? <span className="text-muted">—</span>}</TD>
                  <TD className="max-w-[220px] truncate text-muted" >{s.notes ?? "—"}</TD>
                  <TD className="text-right">
                    {(s.status === "ACTIVE" || s.status === "PENDING") && s.cycle !== "TRIAL" && (
                      <ActionButton variant="ghost" action={cancelSubscription.bind(null, s.id)} confirm="Cancel this subscription? The company status is not changed.">Cancel</ActionButton>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      <Section title="Danger zone" className="mt-6 border-red-200">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-ink">Delete this company</div>
            <p className="text-[13px] text-muted">Permanently removes the workspace with all employees, attendance, payroll, files and user accounts. This cannot be undone.</p>
          </div>
          <Modal trigger={<Button variant="danger"><Trash2 className="h-4 w-4" />Delete company</Button>} title={`Delete ${company.name}`} description="Everything in this workspace is removed permanently." size="sm">
            <ActionForm action={deleteCompany.bind(null, id)} submitLabel="Delete permanently" submitVariant="danger">
              <p className="text-[13px] text-muted">This deletes {num(employeesTotal)} employee record{employeesTotal === 1 ? "" : "s"}, {num(usersTotal)} user account{usersTotal === 1 ? "" : "s"} and {num(payrollRuns)} payroll run{payrollRuns === 1 ? "" : "s"}.</p>
              <Field label={<>Type <strong className="select-all">{company.name}</strong> to confirm</>} required>
                <Input name="confirm" required autoComplete="off" />
              </Field>
            </ActionForm>
          </Modal>
        </div>
      </Section>
    </>
  );
}
