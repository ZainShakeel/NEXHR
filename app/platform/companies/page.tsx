import Link from "next/link";
import { Building2, Plus } from "lucide-react";
import type { CompanyStatus, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requirePlatform } from "@/lib/session";
import { dayOf, fmtDate } from "@/lib/dates";
import { Button, EmptyState, Field, FilterBar, FormGrid, Input, LinkButton, PageHeader, Progress, Section, Select, StatusBadge, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { Pager } from "@/components/platform/Pager";
import { COMPANY_STATUSES, HEADCOUNT_STATUSES, PAGE_SIZE, PLATFORM_TZ, pageOf } from "@/lib/platform";
import { humanize } from "@/lib/format";
import { createCompany } from "../actions";

export const metadata = { title: "Companies" };

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePlatform();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const status = COMPANY_STATUSES.includes(sp.status as CompanyStatus) ? (sp.status as CompanyStatus) : undefined;
  const planId = sp.plan || undefined;
  const page = pageOf(sp.page);

  const where: Prisma.CompanyWhereInput = {
    ...(status ? { status } : {}),
    ...(planId === "none" ? { planId: null } : planId ? { planId } : {}),
    ...(q ? { OR: [
      { name: { contains: q, mode: "insensitive" } },
      { slug: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { users: { some: { role: "OWNER", email: { contains: q, mode: "insensitive" } } } },
    ] } : {}),
  };
  const now = new Date();
  const [total, rows, plans] = await Promise.all([
    db.company.count({ where }),
    db.company.findMany({
      where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      select: {
        id: true, name: true, slug: true, status: true, createdAt: true, trialEndsAt: true, email: true,
        plan: { select: { name: true, maxEmployees: true } },
        users: { where: { role: "OWNER" }, orderBy: { createdAt: "asc" }, take: 1, select: { email: true } },
        subscriptions: { where: { status: "ACTIVE", cycle: { not: "TRIAL" }, endDate: { gte: now } }, orderBy: { endDate: "desc" }, take: 1, select: { endDate: true } },
        _count: { select: { employees: { where: { status: { in: HEADCOUNT_STATUSES } } } } },
      },
    }),
    db.plan.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, code: true, name: true, isActive: true } }),
  ]);
  const filtered = Boolean(q || status || planId);

  return (
    <>
      <PageHeader title="Companies" description={`${total} workspace${total === 1 ? "" : "s"}${filtered ? " match your filters" : ""}`}
        actions={
          <Modal trigger={<Button><Plus className="h-4 w-4" />New company</Button>} title="New company" description="Creates the workspace with default policies and an owner account." size="lg">
            <ActionForm action={createCompany} submitLabel="Create company">
              <Field label="Company name" required><Input name="name" required maxLength={120} /></Field>
              <FormGrid>
                <Field label="Owner name" required><Input name="ownerName" required maxLength={120} /></Field>
                <Field label="Owner e-mail" required hint="Also the sign-in e-mail"><Input name="ownerEmail" type="email" required /></Field>
                <Field label="Temporary password" required hint="At least 8 characters; the owner must change it at first sign-in"><Input name="ownerPassword" type="text" minLength={8} required autoComplete="off" /></Field>
                <Field label="Phone"><Input name="phone" type="tel" /></Field>
                <Field label="Plan">
                  <Select name="planCode" defaultValue={plans.find((p) => p.isActive)?.code ?? ""}>
                    {plans.length === 0 && <option value="">No plans defined yet</option>}
                    {plans.map((p) => <option key={p.id} value={p.code}>{p.name}{p.isActive ? "" : " (inactive)"}</option>)}
                  </Select>
                </Field>
                <Field label="Status">
                  <Select name="status" defaultValue="TRIAL"><option value="TRIAL">Trial</option><option value="ACTIVE">Active</option></Select>
                </Field>
                <Field label="Trial days" hint="Length of the free trial"><Input name="trialDays" type="number" min={0} max={365} defaultValue={14} /></Field>
                <Field label="City"><Input name="city" /></Field>
              </FormGrid>
            </ActionForm>
          </Modal>
        } />

      {sp.deleted && <div role="status" className="mb-4 rounded-lg border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm text-brand-900">The company and all of its data were deleted.</div>}

      <FilterBar>
        <Input name="q" defaultValue={q} placeholder="Search name, slug or e-mail" aria-label="Search companies" className="w-full sm:w-64" />
        <AutoSubmitSelect name="status" defaultValue={status ?? ""} aria-label="Status">
          <option value="">All statuses</option>
          {COMPANY_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="plan" defaultValue={planId ?? ""} aria-label="Plan">
          <option value="">All plans</option>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          <option value="none">No plan</option>
        </AutoSubmitSelect>
        <Button type="submit" variant="outline">Search</Button>
        {filtered && <LinkButton href="/platform/companies" variant="ghost">Clear</LinkButton>}
      </FilterBar>

      <Section padded={false}>
        {rows.length === 0 ? (
          <EmptyState icon={<Building2 />} title={filtered ? "No companies match these filters" : "No companies yet"} description={filtered ? "Try a different search or clear the filters." : "Create the first workspace with New company, or wait for a sign-up."} />
        ) : (
          <>
            <Table>
              <THead><TR><TH>Company</TH><TH>Plan</TH><TH>Status</TH><TH>Employees</TH><TH>Owner</TH><TH>Created</TH><TH>Trial / paid until</TH></TR></THead>
              <TBody>
                {rows.map((c) => {
                  const used = c._count.employees;
                  const limit = c.plan?.maxEmployees ?? null;
                  const pct = limit ? (used / limit) * 100 : 0;
                  const paidUntil = c.subscriptions[0]?.endDate ?? null;
                  const until = paidUntil ?? (c.status === "TRIAL" ? c.trialEndsAt : null);
                  const overdue = until ? until < now : false;
                  return (
                    <TR key={c.id}>
                      <TD>
                        <Link href={`/platform/companies/${c.id}`} className="font-medium text-ink hover:text-brand-700">{c.name}</Link>
                        <div className="text-xs text-muted">{c.slug}</div>
                      </TD>
                      <TD className="whitespace-nowrap">{c.plan?.name ?? <span className="text-muted">No plan</span>}</TD>
                      <TD><StatusBadge status={c.status} /></TD>
                      <TD>
                        <div className="w-28">
                          <div className="mb-1 whitespace-nowrap text-[13px] tabular-nums">{used}{limit ? ` / ${limit}` : ""}</div>
                          {limit ? <Progress value={pct} tone={pct > 100 ? "red" : pct >= 85 ? "amber" : "brand"} /> : null}
                        </div>
                      </TD>
                      <TD className="max-w-[220px] truncate">{c.users[0]?.email ?? c.email ?? <span className="text-muted">No owner</span>}</TD>
                      <TD className="whitespace-nowrap text-muted">{fmtDate(dayOf(c.createdAt, PLATFORM_TZ))}</TD>
                      <TD className="whitespace-nowrap">
                        {until ? (
                          <span className={overdue ? "text-red-600" : undefined}>
                            {fmtDate(dayOf(until, PLATFORM_TZ))}
                            <span className="block text-xs text-muted">{paidUntil ? "Paid period" : overdue ? "Trial ended" : "Trial"}</span>
                          </span>
                        ) : <span className="text-muted">—</span>}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pager base="/platform/companies" page={page} pageSize={PAGE_SIZE} total={total} params={sp} />
          </>
        )}
      </Section>
    </>
  );
}
