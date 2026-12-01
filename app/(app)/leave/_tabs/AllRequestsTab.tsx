import Link from "next/link";
import { Download, Inbox } from "lucide-react";
import { db } from "@/lib/db";
import { fileUrl } from "@/lib/files";
import { fullName, humanize } from "@/lib/format";
import { Button, buttonClass, EmptyState, FilterBar, Input, Person, Section, StatusBadge, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/ui/client";
import { fmtRange } from "@/lib/leave/format";
import { PAGE_SIZE, pageOf, qs, REQUEST_STATUSES, requestWhere, type LeaveCtx } from "@/lib/leave/queries";
import { AttachmentLink, DecisionButtons, Pagination, TypeLabel } from "@/components/leave/bits";

export async function AllRequestsTab({ ctx }: { ctx: LeaveCtx }) {
  const { s, sp, admin } = ctx;
  if (!admin) return null;
  const where = requestWhere(s.companyId, sp);
  const page = pageOf(sp);
  const [types, departments, total, rows] = await Promise.all([
    db.leaveType.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.department.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.leaveRequest.count({ where }),
    db.leaveRequest.findMany({
      where,
      include: {
        leaveType: { select: { name: true, color: true } },
        employee: { select: { id: true, firstName: true, lastName: true, code: true, avatarFileId: true, managerId: true, department: { select: { name: true } } } },
      },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
    }),
  ]);
  const filters = { status: sp.status, type: sp.type, dept: sp.dept, from: sp.from, to: sp.to, q: sp.q };
  const filtered = Object.values(filters).some(Boolean);
  const exportQs = qs(filters);

  return (
    <>
      <FilterBar action="/leave">
        <input type="hidden" name="tab" value="all" />
        <Input name="q" defaultValue={sp.q ?? ""} placeholder="Search employee or code" className="w-full sm:w-52" aria-label="Search employee" />
        <AutoSubmitSelect name="status" defaultValue={sp.status ?? ""} aria-label="Status">
          <option value="">All statuses</option>
          {REQUEST_STATUSES.map((st) => <option key={st} value={st}>{humanize(st)}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="type" defaultValue={sp.type ?? ""} aria-label="Leave type">
          <option value="">All leave types</option>
          {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="dept" defaultValue={sp.dept ?? ""} aria-label="Department">
          <option value="">All departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </AutoSubmitSelect>
        <label className="flex items-center gap-1.5 text-[13px] text-muted">From<Input type="date" name="from" defaultValue={sp.from ?? ""} className="w-[150px]" /></label>
        <label className="flex items-center gap-1.5 text-[13px] text-muted">To<Input type="date" name="to" defaultValue={sp.to ?? ""} className="w-[150px]" /></label>
        <Button type="submit" variant="secondary">Filter</Button>
        {filtered && <Link href="/leave?tab=all" className={buttonClass("ghost")}>Clear</Link>}
        <a href={`/leave/export${exportQs ? `?${exportQs}` : ""}`} download className={buttonClass("outline", "md", "sm:ml-auto")}><Download className="h-4 w-4" />Export CSV</a>
      </FilterBar>

      <Section padded={false}>
        {rows.length === 0 ? (
          <EmptyState icon={<Inbox />} title={filtered ? "No requests match these filters" : "No leave requests yet"}
            description={filtered ? "Try widening the date range or clearing the filters." : "Requests appear here as soon as employees apply for leave."} />
        ) : (
          <>
            <Table>
              <THead><TR><TH>Employee</TH><TH>Leave</TH><TH>Dates</TH><TH className="text-right">Days</TH><TH>Reason</TH><TH>Status</TH><TH /></TR></THead>
              <TBody>
                {rows.map((r) => {
                  const name = fullName(r.employee);
                  const own = r.employeeId === s.employeeId;
                  return (
                    <TR key={r.id}>
                      <TD><Person name={name} sub={r.employee.department?.name ?? r.employee.code} src={fileUrl(r.employee.avatarFileId)} href={`/people/${r.employee.id}`} /></TD>
                      <TD><TypeLabel name={r.leaveType.name} color={r.leaveType.color} className="font-medium" /></TD>
                      <TD className="whitespace-nowrap">{fmtRange(r.startDate, r.endDate)}</TD>
                      <TD className="text-right tabular-nums">{r.days}{r.isHalfDay && <span className="ml-1 text-xs text-muted">half</span>}</TD>
                      <TD className="max-w-[240px]">
                        <div className="truncate" title={r.reason}>{r.reason}</div>
                        <AttachmentLink fileId={r.fileId} />
                      </TD>
                      <TD>
                        <StatusBadge status={r.status} />
                        {r.status !== "PENDING" && (r.decidedByName || r.decisionNote) && (
                          <div className="mt-0.5 max-w-[200px] truncate text-xs text-muted" title={r.decisionNote ?? undefined}>
                            {r.decidedByName && <>by {r.decidedByName}</>}{r.decisionNote && <>{r.decidedByName ? " - " : ""}{r.decisionNote}</>}
                          </div>
                        )}
                      </TD>
                      <TD className="text-right">
                        {(r.status === "PENDING" || r.status === "APPROVED") && (
                          <DecisionButtons id={r.id} who={name} canDecide={r.status === "PENDING" && (!own || !r.employee.managerId)} canCancel />
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination base="/leave" params={{ tab: "all", ...filters }} page={page} total={total} pageSize={PAGE_SIZE} />
          </>
        )}
      </Section>
    </>
  );
}
