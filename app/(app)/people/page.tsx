import Link from "next/link";
import { CalendarPlus, Download, Hourglass, LogOut, Mail, MapPin, Phone, Search, Upload, UserPlus, Users } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { getTeamIds, isAdmin } from "@/lib/permissions";
import { fmtDate, monthRange, today } from "@/lib/dates";
import { cn, fullName, humanize } from "@/lib/format";
import { fileUrl } from "@/lib/files";
import { Avatar, Button, Card, EmptyState, FilterBar, Input, LinkButton, PageHeader, Person, Section, StatCard, StatusBadge, Table, TBody, TD, TH, THead, TR, buttonClass } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/ui/client";
import { Pagination } from "@/components/people/Pagination";
import { EMPLOYEE_STATUSES, EMPLOYMENT_TYPES, PAGE_SIZE, WORKING_STATUSES } from "@/lib/people/constants";
import { directoryWhere } from "@/lib/people/queries";

export const metadata = { title: "Employees" };

type SP = Record<string, string | undefined>;

export default async function PeoplePage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const teamIds = admin ? [] : await getTeamIds(s);
  const manager = !admin && teamIds.length > 0;
  const view: "admin" | "team" | "company" = admin ? "admin" : manager && sp.view !== "company" ? "team" : "company";
  const page = Math.max(1, Number(sp.page) || 1);
  const companyId = s.companyId;

  const [departments, branches] = await Promise.all([
    db.department.findMany({ where: { companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.branch.findMany({ where: { companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  const toggle = manager && (
    <div className="mb-4 inline-flex rounded-lg border border-line bg-white p-0.5 text-sm">
      {([["team", "My team"], ["company", "Company directory"]] as const).map(([k, label]) => (
        <Link key={k} href={k === "team" ? "/people" : "/people?view=company"} className={cn("rounded-md px-3 py-1.5 font-medium", view === k ? "bg-brand-50 text-brand-800" : "text-muted hover:text-ink")}>{label}</Link>
      ))}
    </div>
  );

  // ── Company directory for employees (and managers on request): active people, public fields only ──
  if (view === "company") {
    const where = { ...directoryWhere(companyId, { q: sp.q, department: sp.department, branch: sp.branch }), status: { in: [...WORKING_STATUSES] } };
    const [total, rows] = await Promise.all([
      db.employee.count({ where }),
      db.employee.findMany({
        where, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatarFileId: true, designation: { select: { title: true } }, department: { select: { name: true } }, branch: { select: { name: true } } },
      }),
    ]);
    const filtered = Boolean(sp.q || sp.department || sp.branch);
    return (
      <>
        <PageHeader title="Employees" description="Find and contact your colleagues." actions={<LinkButton href="/people/org-chart" variant="outline">Org chart</LinkButton>} />
        {toggle}
        <FilterBar>
          {manager && <input type="hidden" name="view" value="company" />}
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted" />
            <Input name="q" defaultValue={sp.q ?? ""} placeholder="Search name or e-mail" className="pl-8" />
          </div>
          <AutoSubmitSelect name="department" defaultValue={sp.department ?? ""} aria-label="Department">
            <option value="">All departments</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </AutoSubmitSelect>
          <AutoSubmitSelect name="branch" defaultValue={sp.branch ?? ""} aria-label="Branch">
            <option value="">All branches</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </AutoSubmitSelect>
          <Button type="submit" variant="outline">Search</Button>
          {filtered && <Link href={manager ? "/people?view=company" : "/people"} className={buttonClass("ghost")}>Clear</Link>}
        </FilterBar>
        {rows.length === 0 ? (
          <Card><EmptyState icon={<Users />} title={filtered ? "No one matches your search" : "No employees yet"} description={filtered ? "Try a different name or clear the filters." : "Colleagues will appear here once HR adds them."} /></Card>
        ) : (
          <Card>
            <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
              {rows.map((e) => {
                const name = fullName(e);
                // Photos are private files: only the owner (or their managers / HR) can load them.
                const src = e.id === s.employeeId || teamIds.includes(e.id) ? fileUrl(e.avatarFileId) : null;
                return (
                  <Link key={e.id} href={`/people/${e.id}`} className="flex gap-3 rounded-lg border border-line p-3.5 transition-shadow hover:shadow-md">
                    <Avatar name={name} src={src} size={44} />
                    <div className="min-w-0 text-[13px]">
                      <div className="truncate text-sm font-semibold text-ink">{name}</div>
                      <div className="truncate text-muted">{[e.designation?.title, e.department?.name].filter(Boolean).join(" · ") || "No designation"}</div>
                      <div className="mt-2 space-y-1 text-muted">
                        <div className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{e.email}</span></div>
                        {e.phone && <div className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{e.phone}</span></div>}
                        {e.branch && <div className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{e.branch.name}</span></div>}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
            <Pagination base="/people" params={sp} page={page} pageSize={PAGE_SIZE} total={total} noun="people" />
          </Card>
        )}
      </>
    );
  }

  // ── Admin table (whole company) or a manager's reporting line ──
  const filters = { q: sp.q, department: sp.department, branch: sp.branch, status: sp.status, type: sp.type };
  const where = directoryWhere(companyId, filters, admin ? undefined : teamIds);
  const now = today(s.company.timezone);
  const month = monthRange(now.getUTCFullYear(), now.getUTCMonth() + 1);
  const [total, rows, stats] = await Promise.all([
    db.employee.count({ where }),
    db.employee.findMany({
      where, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      include: { department: { select: { name: true } }, designation: { select: { title: true } }, branch: { select: { name: true } }, manager: { select: { id: true, firstName: true, lastName: true } } },
    }),
    admin ? Promise.all([
      db.employee.count({ where: { companyId, status: { in: [...WORKING_STATUSES] } } }),
      db.employee.count({ where: { companyId, status: "PROBATION" } }),
      db.employee.count({ where: { companyId, status: "NOTICE_PERIOD" } }),
      db.employee.count({ where: { companyId, joinDate: { gte: month.start, lte: month.end } } }),
    ]) : null,
  ]);
  const filtered = Object.values(filters).some(Boolean);
  const exportQs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <>
      <PageHeader title="Employees" description={admin ? "Everyone in your company, their roles and reporting lines." : "People in your reporting line."}
        actions={admin ? (
          <>
            <a href={`/people/export${exportQs ? `?${exportQs}` : ""}`} download className={buttonClass("outline")}><Download className="h-4 w-4" />Export CSV</a>
            <LinkButton href="/people/import" variant="outline"><Upload className="h-4 w-4" />Import CSV</LinkButton>
            <LinkButton href="/people/new"><UserPlus className="h-4 w-4" />Add employee</LinkButton>
          </>
        ) : <LinkButton href="/people/org-chart" variant="outline">Org chart</LinkButton>} />

      {stats && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Total active" value={stats[0]} icon={<Users />} href="/people" />
          <StatCard label="On probation" value={stats[1]} icon={<Hourglass />} tone="amber" href="/people?status=PROBATION" />
          <StatCard label="On notice" value={stats[2]} icon={<LogOut />} tone="red" href="/people?status=NOTICE_PERIOD" />
          <StatCard label="Joined this month" value={stats[3]} icon={<CalendarPlus />} tone="blue" />
        </div>
      )}
      {toggle}

      <FilterBar>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted" />
          <Input name="q" defaultValue={sp.q ?? ""} placeholder="Search name, code or e-mail" className="pl-8" />
        </div>
        <AutoSubmitSelect name="department" defaultValue={sp.department ?? ""} aria-label="Department">
          <option value="">All departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="branch" defaultValue={sp.branch ?? ""} aria-label="Branch">
          <option value="">All branches</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="status" defaultValue={sp.status ?? ""} aria-label="Status">
          <option value="">Current employees</option>
          {EMPLOYEE_STATUSES.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}
          <option value="ALL">All (incl. exited)</option>
        </AutoSubmitSelect>
        <AutoSubmitSelect name="type" defaultValue={sp.type ?? ""} aria-label="Employment type">
          <option value="">All types</option>
          {EMPLOYMENT_TYPES.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}
        </AutoSubmitSelect>
        <Button type="submit" variant="outline">Search</Button>
        {filtered && <Link href="/people" className={buttonClass("ghost")}>Clear</Link>}
      </FilterBar>

      <Section padded={false}>
        {rows.length === 0 ? (
          <EmptyState icon={<Users />} title={filtered ? "No employees match these filters" : "No employees yet"}
            description={filtered ? "Try changing or clearing the filters." : admin ? "Add your first employee or import your team from a CSV file." : undefined}
            action={!filtered && admin ? <LinkButton href="/people/new">Add employee</LinkButton> : undefined} />
        ) : (
          <>
            <Table>
              <THead><TR><TH>Employee</TH><TH>Code</TH><TH>Department</TH><TH>Designation</TH><TH>Branch</TH><TH>Manager</TH><TH>Joined</TH><TH>Status</TH></TR></THead>
              <TBody>
                {rows.map((e) => (
                  <TR key={e.id}>
                    <TD><Person name={fullName(e)} sub={e.email} src={fileUrl(e.avatarFileId)} href={`/people/${e.id}`} /></TD>
                    <TD className="whitespace-nowrap tabular-nums text-muted">{e.code}</TD>
                    <TD>{e.department?.name ?? "-"}</TD>
                    <TD>{e.designation?.title ?? "-"}</TD>
                    <TD>{e.branch?.name ?? "-"}</TD>
                    <TD className="whitespace-nowrap">{e.manager ? <Link href={`/people/${e.manager.id}`} className="hover:text-brand-700">{fullName(e.manager)}</Link> : "-"}</TD>
                    <TD className="whitespace-nowrap">{fmtDate(e.joinDate)}</TD>
                    <TD><StatusBadge status={e.status} /></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pagination base="/people" params={sp} page={page} pageSize={PAGE_SIZE} total={total} />
          </>
        )}
      </Section>
    </>
  );
}
