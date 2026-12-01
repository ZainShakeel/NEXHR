import Link from "next/link";
import { Download, History } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { fmtDateTime } from "@/lib/dates";
import { cn, humanize, num } from "@/lib/format";
import { Badge, Button, EmptyState, Field, FilterBar, Input, LinkButton, PageHeader, Section, Select, Table, TBody, TD, TH, THead, TR, buttonClass, type Tone } from "@/components/ui";
import { auditFilters, auditWhere } from "./query";

export const metadata = { title: "Audit log" };

const PER_PAGE = 25;
function actionTone(a: string): Tone {
  if (/DELETE|REJECT|FAIL|DEACTIVATE|TERMINATE|CANCEL/.test(a)) return "red";
  if (/CREATE|APPROVE|ACTIVATE|REGISTER|PAID|JOB_RUN/.test(a)) return "green";
  if (/UPDATE|RESET|TRANSFER|REQUEST/.test(a)) return "amber";
  return "gray";
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const tz = s.company.timezone;
  const f = auditFilters(sp);
  const where = auditWhere(s.companyId, f, tz);
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);

  const [total, rows, entities, actions, userIds] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PER_PAGE, take: PER_PAGE }),
    db.auditLog.groupBy({ by: ["entity"], where: { companyId: s.companyId }, orderBy: { entity: "asc" } }),
    db.auditLog.groupBy({ by: ["action"], where: { companyId: s.companyId }, orderBy: { action: "asc" } }),
    db.auditLog.groupBy({ by: ["userId"], where: { companyId: s.companyId, userId: { not: null } } }),
  ]);
  const users = userIds.length ? await db.user.findMany({ where: { companyId: s.companyId, id: { in: userIds.map((u) => u.userId!) } }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
  const filtered = [...query.keys()].length > 0;
  const pageHref = (p: number) => { const q = new URLSearchParams(query); if (p > 1) q.set("page", String(p)); const qs = q.toString(); return `/settings/audit${qs ? `?${qs}` : ""}`; };

  return (
    <div>
      <PageHeader title="Audit log" description="Who changed what, and when. Entries cannot be edited or deleted."
        actions={total > 0 && <a href={`/settings/audit/export${filtered ? `?${query}` : ""}`} download className={buttonClass("outline")}><Download className="h-4 w-4" />Export CSV</a>} />

      <FilterBar>
        <Field label="Search"><Input name="q" defaultValue={f.q} placeholder="Summary, user or entity" className="w-56" /></Field>
        <Field label="User"><Select name="user" defaultValue={f.user} className="w-44"><option value="">Everyone</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}<option value="system">System / removed users</option></Select></Field>
        <Field label="Entity"><Select name="entity" defaultValue={f.entity} className="w-40"><option value="">All entities</option>{entities.map((e) => <option key={e.entity} value={e.entity}>{humanize(e.entity.replace(/([a-z])([A-Z])/g, "$1 $2"))}</option>)}</Select></Field>
        <Field label="Action"><Select name="action" defaultValue={f.action} className="w-40"><option value="">All actions</option>{actions.map((a) => <option key={a.action} value={a.action}>{humanize(a.action)}</option>)}</Select></Field>
        <Field label="From"><Input type="date" name="from" defaultValue={f.from} className="w-40" /></Field>
        <Field label="To"><Input type="date" name="to" defaultValue={f.to} className="w-40" /></Field>
        <Button type="submit">Apply</Button>
        {filtered && <LinkButton href="/settings/audit" variant="ghost">Clear</LinkButton>}
      </FilterBar>

      <Section padded={false}>
        {rows.length === 0 ? <EmptyState icon={<History />} title={filtered ? "No entries match these filters" : "No activity recorded yet"} description={filtered ? "Try a wider date range or clear the filters." : "Changes made by admins and managers will be recorded here."} /> : (
          <>
            <Table>
              <THead><tr><TH>When</TH><TH>User</TH><TH>Action</TH><TH>Entity</TH><TH>Summary</TH></tr></THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.id}>
                    <TD className="whitespace-nowrap text-muted">{fmtDateTime(r.createdAt, tz)}</TD>
                    <TD className="whitespace-nowrap font-medium text-ink">{r.userName ?? "System"}</TD>
                    <TD><Badge tone={actionTone(r.action)}>{humanize(r.action)}</Badge></TD>
                    <TD className="whitespace-nowrap text-muted">{humanize(r.entity.replace(/([a-z])([A-Z])/g, "$1 $2"))}</TD>
                    <TD className="min-w-72">{r.summary}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-[13px] text-muted">
              <span>Showing {num((page - 1) * PER_PAGE + 1)} to {num(Math.min(page * PER_PAGE, total))} of {num(total)} entries</span>
              <div className="flex items-center gap-2">
                <Link href={pageHref(page - 1)} aria-disabled={page <= 1} className={cn(buttonClass("outline", "sm"), page <= 1 && "pointer-events-none opacity-50")}>Previous</Link>
                <span>Page {page} of {pages}</span>
                <Link href={pageHref(page + 1)} aria-disabled={page >= pages} className={cn(buttonClass("outline", "sm"), page >= pages && "pointer-events-none opacity-50")}>Next</Link>
              </div>
            </div>
          </>
        )}
      </Section>
    </div>
  );
}
