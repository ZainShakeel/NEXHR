import Link from "next/link";
import { Download, MapPin, MapPinOff } from "lucide-react";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { DAY_LABEL } from "@/lib/calendar";
import { addDays, fmtDate, fmtMinutes, fmtTime, parseDate, today, ymd } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { Button, buttonClass, EmptyState, FilterBar, Input, Person, Section, Select, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { ActionButton, Modal } from "@/components/ui/client";
import { DAY_CODES, loadDaily } from "@/lib/attendance/queries";
import { SOURCE_LABEL } from "@/lib/attendance/ui";
import { deleteEntry, markAbsent } from "../actions";
import { CodeBadge, EntryForm, type SP } from "./shared";

const PAGE = 50;

export async function DailyTab({ s, sp }: { s: Session; sp: SP }) {
  const tz = s.company.timezone;
  const t = today(tz);
  let date = parseDate(sp.date) ?? t;
  if (date > t) date = t;
  const [departments, branches, all, employees] = await Promise.all([
    db.department.findMany({ where: { companyId: s.companyId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.branch.findMany({ where: { companyId: s.companyId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    loadDaily(s.companyId, date, {
      departmentId: sp.dept || undefined, branchId: sp.branch || undefined,
      status: sp.status === "NONE" ? "-" : DAY_CODES.find((c) => c === sp.status),
    }),
    db.employee.findMany({
      where: { companyId: s.companyId, joinDate: { lte: t }, OR: [{ exitDate: null }, { exitDate: { gte: addDays(t, -62) } }] },
      select: { id: true, firstName: true, lastName: true, code: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
  ]);
  const pages = Math.max(1, Math.ceil(all.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const rows = all.slice((page - 1) * PAGE, page * PAGE);

  const q = new URLSearchParams({ date: ymd(date) });
  if (sp.dept) q.set("dept", sp.dept);
  if (sp.branch) q.set("branch", sp.branch);
  if (sp.status) q.set("status", sp.status);
  const pageHref = (p: number) => `/attendance?tab=daily&${q}&page=${p}`;
  const dayHref = (d: Date) => { const n = new URLSearchParams(q); n.set("date", ymd(d)); return `/attendance?tab=daily&${n}`; };
  const counts = all.reduce<Record<string, number>>((m, r) => { m[r.day.code] = (m[r.day.code] ?? 0) + 1; return m; }, {});

  return (
    <div>
      <FilterBar>
        <input type="hidden" name="tab" value="daily" />
        <Link href={dayHref(addDays(date, -1))} className={buttonClass("outline")}>Previous day</Link>
        <Input type="date" name="date" defaultValue={ymd(date)} max={ymd(t)} className="w-40" aria-label="Date" />
        {date < t && <Link href={dayHref(addDays(date, 1))} className={buttonClass("outline")}>Next day</Link>}
        <Select name="dept" defaultValue={sp.dept ?? ""} className="w-44" aria-label="Department">
          <option value="">All departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
        <Select name="branch" defaultValue={sp.branch ?? ""} className="w-40" aria-label="Branch">
          <option value="">All branches</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
        <Select name="status" defaultValue={sp.status ?? ""} className="w-40" aria-label="Status">
          <option value="">Any status</option>
          {DAY_CODES.map((c) => <option key={c} value={c}>{DAY_LABEL[c]}</option>)}
          <option value="NONE">Not marked</option>
        </Select>
        <Button type="submit" variant="outline">Apply</Button>
      </FilterBar>

      <Section padded={false}
        title={fmtDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        description={all.length ? `${all.length} employee${all.length === 1 ? "" : "s"} · ${(counts.P ?? 0) + (counts.L ?? 0) + (counts.HD ?? 0)} present · ${counts.L ?? 0} late · ${counts.A ?? 0} absent · ${(counts.LV ?? 0) + (counts.UL ?? 0)} on leave` : undefined}
        actions={<>
          <a href={`/attendance/export/daily?${q}`} download className={buttonClass("outline", "sm")}><Download className="h-4 w-4" />Export CSV</a>
          <Modal trigger={<Button size="sm">Add / edit entry</Button>} title="Add or edit an attendance entry" description="Creates the entry for that day, or replaces the existing one.">
            <EntryForm tz={tz} date={date} employees={employees.map((e) => ({ id: e.id, name: fullName(e), code: e.code }))} />
          </Modal>
        </>}>
        {rows.length === 0 ? <EmptyState title="No employees match" description="Try a different date or clear the filters." /> : (
          <Table>
            <THead><TR><TH>Employee</TH><TH>Status</TH><TH>In</TH><TH>Out</TH><TH>Late</TH><TH>Worked</TH><TH>Overtime</TH><TH>Source</TH><TH>Location</TH><TH className="text-right">Actions</TH></TR></THead>
            <TBody>
              {rows.map((r) => {
                const a = r.day.attendance;
                return (
                  <TR key={r.id}>
                    <TD><Person name={r.name} sub={[r.code, r.department].filter(Boolean).join(" · ")} href={`/people/${r.id}`} /></TD>
                    <TD>
                      <CodeBadge code={r.day.code} />
                      {(r.day.holiday || r.day.leave) && <div className="mt-0.5 text-xs text-muted">{r.day.leave?.typeName ?? r.day.holiday}</div>}
                    </TD>
                    <TD className="whitespace-nowrap tabular-nums">{a?.checkIn ? fmtTime(a.checkIn, tz) : "—"}</TD>
                    <TD className="whitespace-nowrap tabular-nums">{a?.checkOut ? fmtTime(a.checkOut, tz) : "—"}</TD>
                    <TD className="whitespace-nowrap tabular-nums">{a?.lateMinutes ? <span className="text-amber-700">{fmtMinutes(a.lateMinutes)}</span> : "—"}</TD>
                    <TD className="whitespace-nowrap tabular-nums">{a?.checkOut ? fmtMinutes(a.workedMinutes) : "—"}</TD>
                    <TD className="whitespace-nowrap tabular-nums">{a?.overtimeMinutes ? <>{fmtMinutes(a.overtimeMinutes)}<span className="ml-1 text-xs text-muted">{a.overtimeApproved ? "approved" : "pending"}</span></> : "—"}</TD>
                    <TD className="whitespace-nowrap text-[13px] text-muted">
                      {a ? SOURCE_LABEL[a.source] ?? a.source : "—"}
                      {a?.note && <div className="max-w-40 truncate text-xs" title={a.note}>{a.note}</div>}
                    </TD>
                    <TD className="whitespace-nowrap text-[13px]">
                      {!a?.checkIn ? <span className="text-muted">—</span>
                        : a.inGeofence === true ? <span className="inline-flex items-center gap-1 text-emerald-700"><MapPin className="h-3.5 w-3.5" />In office</span>
                        : a.inGeofence === false ? <span className="inline-flex items-center gap-1 text-amber-700"><MapPinOff className="h-3.5 w-3.5" />Outside</span>
                        : <span className="text-muted">{a.workMode === "REMOTE" ? "Remote" : "No location"}</span>}
                      {a?.checkIn && a.inGeofence != null && a.workMode === "REMOTE" && <div className="text-xs text-muted">Remote</div>}
                    </TD>
                    <TD className="text-right">
                      <div className="flex justify-end gap-1.5">
                        <Modal trigger={<Button variant="outline" size="sm">{a ? "Edit" : "Add"}</Button>} title={`${a ? "Edit" : "Add"} entry — ${r.name}`} description={fmtDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}>
                          <EntryForm tz={tz} date={date} employee={{ id: r.id, name: r.name }} day={r.day} />
                        </Modal>
                        {!a && <ActionButton action={markAbsent.bind(null, r.id, ymd(date))} variant="ghost" confirm={`Mark ${r.name} absent on ${fmtDate(date)}?`}>Mark absent</ActionButton>}
                        {a && <ActionButton action={deleteEntry.bind(null, a.id)} variant="ghost" confirm={`Remove the attendance entry of ${r.name} for ${fmtDate(date)}? The day will fall back to leave / holiday / absent.`}>Remove</ActionButton>}
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-line px-5 py-3 text-sm text-muted">
            <span>Page {page} of {pages}</span>
            <div className="flex gap-2">
              {page > 1 && <Link href={pageHref(page - 1)} className={buttonClass("outline", "sm")}>Previous</Link>}
              {page < pages && <Link href={pageHref(page + 1)} className={buttonClass("outline", "sm")}>Next</Link>}
            </div>
          </div>
        )}
      </Section>
    </div>
  );
}
