import Link from "next/link";
import { History, Mail, Play, ShieldCheck, UserPlus, Workflow } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requirePlatform } from "@/lib/session";
import { fmtDateTime, timeAgo } from "@/lib/dates";
import { humanize } from "@/lib/format";
import { JOBS } from "@/lib/automation/jobs";
import { Badge, Button, EmptyState, Field, FilterBar, FormGrid, Input, LinkButton, PageHeader, Section, StatusBadge, Table, TBody, TD, TH, THead, TR, Tabs } from "@/components/ui";
import { ActionButton, ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { Pager } from "@/components/platform/Pager";
import { PAGE_SIZE, PLATFORM_TZ, pageOf } from "@/lib/platform";
import { addSuperAdmin, changeOwnPassword, runAutomationJob, setSuperAdminActive } from "../actions";

export const metadata = { title: "System" };

const TABS = [
  { key: "automation", label: "Automation" },
  { key: "email", label: "E-mail log" },
  { key: "audit", label: "Audit events" },
  { key: "admins", label: "Super admins" },
];
const EMAIL_STATUSES = ["SENT", "LOGGED", "FAILED"];

export default async function SystemPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requirePlatform();
  const sp = await searchParams;
  const tab = TABS.some((t) => t.key === sp.tab) ? sp.tab! : "automation";
  return (
    <>
      <PageHeader title="System" description="Automation, outgoing e-mail, audit trail and platform accounts." />
      <Tabs base="/platform/system" active={tab} tabs={TABS} />
      {tab === "automation" && <Automation sp={sp} />}
      {tab === "email" && <EmailLog sp={sp} />}
      {tab === "audit" && <Audit sp={sp} />}
      {tab === "admins" && <Admins meId={s.userId} />}
    </>
  );
}

type SP = Record<string, string | undefined>;

async function Automation({ sp }: { sp: SP }) {
  const job = sp.job && JOBS.some((j) => j.id === sp.job) ? sp.job : undefined;
  const status = sp.status === "SUCCESS" || sp.status === "FAILED" || sp.status === "RUNNING" ? sp.status : undefined;
  const page = pageOf(sp.page);
  const where: Prisma.AutomationRunWhereInput = { ...(job ? { job } : {}), ...(status ? { status } : {}) };
  const [total, runs, lastRuns] = await Promise.all([
    db.automationRun.count({ where }),
    db.automationRun.findMany({ where, orderBy: { startedAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    Promise.all(JOBS.map((j) => db.automationRun.findFirst({ where: { job: j.id }, orderBy: { startedAt: "desc" } }))),
  ]);
  const nameOf = (id: string) => JOBS.find((j) => j.id === id)?.name ?? id;
  return (
    <>
      <Section title="Jobs" description="Each job runs for every active and trial company. Run now starts it immediately for all of them." padded={false}>
        {JOBS.length === 0 ? <EmptyState icon={<Workflow />} title="No automation jobs are registered" /> : (
          <Table>
            <THead><TR><TH>Job</TH><TH>Schedule</TH><TH>Last run</TH><TH>Result</TH><TH /></TR></THead>
            <TBody>
              {JOBS.map((j, i) => {
                const last = lastRuns[i];
                return (
                  <TR key={j.id}>
                    <TD><div className="font-medium text-ink">{j.name}</div><div className="max-w-md text-xs text-muted">{j.description}</div></TD>
                    <TD className="whitespace-nowrap">{j.schedule}</TD>
                    <TD className="whitespace-nowrap text-muted">{last ? timeAgo(last.startedAt) : "Never"}</TD>
                    <TD>{last ? <StatusBadge status={last.status} /> : <span className="text-muted">—</span>}</TD>
                    <TD className="text-right"><ActionButton action={runAutomationJob.bind(null, j.id)} confirm={`Run "${j.name}" now for all companies?`}><Play className="h-3.5 w-3.5" />Run now</ActionButton></TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Section>

      <div className="mt-6">
        <FilterBar>
          <input type="hidden" name="tab" value="automation" />
          <AutoSubmitSelect name="job" defaultValue={job ?? ""} aria-label="Job">
            <option value="">All jobs</option>
            {JOBS.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
          </AutoSubmitSelect>
          <AutoSubmitSelect name="status" defaultValue={status ?? ""} aria-label="Result">
            <option value="">All results</option>
            <option value="SUCCESS">Success</option>
            <option value="FAILED">Failed</option>
            <option value="RUNNING">Running</option>
          </AutoSubmitSelect>
          {(job || status) && <LinkButton href="/platform/system?tab=automation" variant="ghost">Clear</LinkButton>}
        </FilterBar>
        <Section title="Run history" padded={false}>
          {runs.length === 0 ? <EmptyState icon={<History />} title="No runs recorded" description="Runs appear here once the scheduler, a cron call or Run now executes a job." /> : (
            <>
              <Table>
                <THead><TR><TH>Started</TH><TH>Job</TH><TH>Trigger</TH><TH>Result</TH><TH>Duration</TH><TH>Summary</TH></TR></THead>
                <TBody>
                  {runs.map((r) => (
                    <TR key={r.id}>
                      <TD className="whitespace-nowrap">{fmtDateTime(r.startedAt, PLATFORM_TZ)}</TD>
                      <TD className="whitespace-nowrap font-medium text-ink">{nameOf(r.job)}</TD>
                      <TD>{humanize(r.trigger)}</TD>
                      <TD><StatusBadge status={r.status} /></TD>
                      <TD className="whitespace-nowrap tabular-nums text-muted">{r.finishedAt ? `${Math.max(0, (r.finishedAt.getTime() - r.startedAt.getTime()) / 1000).toFixed(1)}s` : "—"}</TD>
                      <TD className="min-w-[260px] max-w-xl text-[13px] text-muted">{r.summary ?? "—"}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
              <Pager base="/platform/system" page={page} pageSize={PAGE_SIZE} total={total} params={{ ...sp, tab: "automation" }} />
            </>
          )}
        </Section>
      </div>
    </>
  );
}

async function EmailLog({ sp }: { sp: SP }) {
  const status = EMAIL_STATUSES.includes(sp.status ?? "") ? sp.status : undefined;
  const q = (sp.q ?? "").trim();
  const page = pageOf(sp.page);
  const where: Prisma.EmailLogWhereInput = {
    ...(status ? { status } : {}),
    ...(q ? { OR: [{ to: { contains: q, mode: "insensitive" } }, { subject: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const [total, mails] = await Promise.all([
    db.emailLog.count({ where }),
    db.emailLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
  ]);
  const companyIds = [...new Set(mails.map((m) => m.companyId).filter(Boolean) as string[])];
  const companies = companyIds.length ? await db.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true } }) : [];
  const companyName = new Map(companies.map((c) => [c.id, c.name]));
  return (
    <>
      <FilterBar>
        <input type="hidden" name="tab" value="email" />
        <Input name="q" defaultValue={q} placeholder="Search recipient or subject" aria-label="Search e-mails" className="w-full sm:w-64" />
        <AutoSubmitSelect name="status" defaultValue={status ?? ""} aria-label="Status">
          <option value="">All statuses</option>
          <option value="SENT">Sent</option>
          <option value="LOGGED">Logged (no provider)</option>
          <option value="FAILED">Failed</option>
        </AutoSubmitSelect>
        <Button type="submit" variant="outline">Search</Button>
        {(q || status) && <LinkButton href="/platform/system?tab=email" variant="ghost">Clear</LinkButton>}
      </FilterBar>
      <Section padded={false}>
        {mails.length === 0 ? <EmptyState icon={<Mail />} title="No e-mails found" description="Every outgoing message, including website contact requests, is recorded here." /> : (
          <>
            <Table>
              <THead><TR><TH>When</TH><TH>To</TH><TH>Subject</TH><TH>Company</TH><TH>Status</TH><TH /></TR></THead>
              <TBody>
                {mails.map((m) => (
                  <TR key={m.id}>
                    <TD className="whitespace-nowrap">{fmtDateTime(m.createdAt, PLATFORM_TZ)}</TD>
                    <TD className="max-w-[220px] truncate">{m.to}</TD>
                    <TD className="max-w-[320px] truncate font-medium text-ink">{m.subject}</TD>
                    <TD className="whitespace-nowrap">{m.companyId ? (companyName.has(m.companyId) ? <Link href={`/platform/companies/${m.companyId}`} className="hover:text-brand-700">{companyName.get(m.companyId)}</Link> : <span className="text-muted">Deleted company</span>) : <span className="text-muted">Platform</span>}</TD>
                    <TD><StatusBadge status={m.status} />{m.error && <div className="mt-1 max-w-[200px] truncate text-xs text-red-600" title={m.error}>{m.error}</div>}</TD>
                    <TD className="text-right">
                      <Modal trigger={<Button variant="ghost" size="sm">View</Button>} title={m.subject} description={`To ${m.to} · ${fmtDateTime(m.createdAt, PLATFORM_TZ)}`} size="lg">
                        <pre className="whitespace-pre-wrap break-words font-sans text-[13px] text-ink">{m.body}</pre>
                        {m.error && <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{m.error}</p>}
                      </Modal>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pager base="/platform/system" page={page} pageSize={PAGE_SIZE} total={total} params={{ ...sp, tab: "email" }} />
          </>
        )}
      </Section>
    </>
  );
}

async function Audit({ sp }: { sp: SP }) {
  const q = (sp.q ?? "").trim();
  const scope = sp.scope === "platform" || sp.scope === "tenant" ? sp.scope : undefined;
  const page = pageOf(sp.page);
  const where: Prisma.AuditLogWhereInput = {
    ...(scope === "platform" ? { companyId: null } : scope === "tenant" ? { companyId: { not: null } } : {}),
    ...(q ? { OR: [
      { summary: { contains: q, mode: "insensitive" } },
      { action: { contains: q, mode: "insensitive" } },
      { userName: { contains: q, mode: "insensitive" } },
      { company: { name: { contains: q, mode: "insensitive" } } },
    ] } : {}),
  };
  const [total, events] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { company: { select: { id: true, name: true } } } }),
  ]);
  return (
    <>
      <FilterBar>
        <input type="hidden" name="tab" value="audit" />
        <Input name="q" defaultValue={q} placeholder="Search summary, action, user or company" aria-label="Search audit events" className="w-full sm:w-72" />
        <AutoSubmitSelect name="scope" defaultValue={scope ?? ""} aria-label="Scope">
          <option value="">All events</option>
          <option value="tenant">Company events</option>
          <option value="platform">Platform events</option>
        </AutoSubmitSelect>
        <Button type="submit" variant="outline">Search</Button>
        {(q || scope) && <LinkButton href="/platform/system?tab=audit" variant="ghost">Clear</LinkButton>}
      </FilterBar>
      <Section padded={false}>
        {events.length === 0 ? <EmptyState icon={<History />} title="No audit events found" /> : (
          <>
            <Table>
              <THead><TR><TH>When</TH><TH>Company</TH><TH>User</TH><TH>Action</TH><TH>Entity</TH><TH>Summary</TH></TR></THead>
              <TBody>
                {events.map((e) => (
                  <TR key={e.id}>
                    <TD className="whitespace-nowrap">{fmtDateTime(e.createdAt, PLATFORM_TZ)}</TD>
                    <TD className="whitespace-nowrap">{e.company ? <Link href={`/platform/companies/${e.company.id}`} className="font-medium text-ink hover:text-brand-700">{e.company.name}</Link> : <span className="text-muted">Platform</span>}</TD>
                    <TD className="whitespace-nowrap">{e.userName ?? "System"}</TD>
                    <TD><Badge tone="gray">{humanize(e.action)}</Badge></TD>
                    <TD className="whitespace-nowrap text-muted">{e.entity}</TD>
                    <TD className="min-w-[260px] max-w-xl text-[13px]">{e.summary}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pager base="/platform/system" page={page} pageSize={PAGE_SIZE} total={total} params={{ ...sp, tab: "audit" }} />
          </>
        )}
      </Section>
    </>
  );
}

async function Admins({ meId }: { meId: string }) {
  const admins = await db.user.findMany({ where: { role: "SUPER_ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, email: true, isActive: true, lastLoginAt: true, createdAt: true } });
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Section title="Super admins" description="People who can use this console" padded={false} className="xl:col-span-2"
        actions={
          <Modal trigger={<Button size="sm"><UserPlus className="h-4 w-4" />Add super admin</Button>} title="Add super admin" description="This person gets full access to every company.">
            <ActionForm action={addSuperAdmin} submitLabel="Add super admin">
              <FormGrid>
                <Field label="Name" required><Input name="name" required maxLength={120} /></Field>
                <Field label="E-mail" required><Input name="email" type="email" required /></Field>
              </FormGrid>
              <Field label="Password" required hint="At least 8 characters. Share it securely; they can change it here after signing in."><Input name="password" type="text" minLength={8} required autoComplete="off" /></Field>
            </ActionForm>
          </Modal>
        }>
        {admins.length === 0 ? <EmptyState icon={<ShieldCheck />} title="No super admins" /> : (
          <Table>
            <THead><TR><TH>Name</TH><TH>Status</TH><TH>Last sign-in</TH><TH>Added</TH><TH /></TR></THead>
            <TBody>
              {admins.map((a) => (
                <TR key={a.id}>
                  <TD><div className="font-medium text-ink">{a.name}{a.id === meId && <span className="ml-2 text-xs font-normal text-muted">(you)</span>}</div><div className="text-xs text-muted">{a.email}</div></TD>
                  <TD>{a.isActive ? <StatusBadge status="ACTIVE" /> : <Badge tone="gray">Deactivated</Badge>}</TD>
                  <TD className="whitespace-nowrap text-muted">{a.lastLoginAt ? fmtDateTime(a.lastLoginAt, PLATFORM_TZ) : "Never"}</TD>
                  <TD className="whitespace-nowrap text-muted">{fmtDateTime(a.createdAt, PLATFORM_TZ)}</TD>
                  <TD className="text-right">
                    {a.id !== meId && (a.isActive
                      ? <ActionButton variant="ghost" action={setSuperAdminActive.bind(null, a.id, false)} confirm={`Deactivate ${a.name}? They will no longer be able to sign in.`}>Deactivate</ActionButton>
                      : <ActionButton action={setSuperAdminActive.bind(null, a.id, true)}>Re-activate</ActionButton>)}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      <Section title="Change your password">
        <ActionForm action={changeOwnPassword} submitLabel="Update password">
          <Field label="Current password" required><Input name="current" type="password" autoComplete="current-password" required /></Field>
          <Field label="New password" required hint="At least 8 characters"><Input name="password" type="password" autoComplete="new-password" minLength={8} required /></Field>
          <Field label="Confirm new password" required><Input name="confirm" type="password" autoComplete="new-password" minLength={8} required /></Field>
        </ActionForm>
      </Section>
    </div>
  );
}
