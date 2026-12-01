import Link from "next/link";
import type { AttendanceRequest } from "@prisma/client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DAY_LABEL, type DayCode, type DayInfo } from "@/lib/calendar";
import { fmtDate, fmtDateTime, fmtMinutes, fmtTime, timeInTz, ymd } from "@/lib/dates";
import { cn, fullName } from "@/lib/format";
import { Button, buttonClass, Field, FilterBar, FormGrid, Input, Person, Select, StatusBadge, Table, TBody, TD, TH, THead, TR, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { CODE_CELL, CODE_ORDER, monthLabelOf, requestTypeLabel, shiftMonth } from "@/lib/attendance/ui";
import { approveRequest, cancelRequest, rejectRequest, saveEntry } from "../actions";

export type SP = Record<string, string | undefined>;

export function CodeBadge({ code, className }: { code: DayCode; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", CODE_CELL[code], className)}>{code === "-" ? "Not marked" : DAY_LABEL[code]}</span>;
}

export function Legend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted">
      {CODE_ORDER.map((c) => (
        <span key={c} className="inline-flex items-center gap-1.5">
          <span className={cn("grid h-5 min-w-6 place-items-center rounded px-1 text-[10px] font-semibold", CODE_CELL[c])}>{c}</span>{DAY_LABEL[c]}
        </span>
      ))}
    </div>
  );
}

/** Tooltip text for one resolved day. */
export function dayTitle(d: DayInfo, tz: string): string {
  const parts = [`${fmtDate(d.date, { weekday: "short", day: "2-digit", month: "short" })} · ${d.code === "-" ? "Not marked" : DAY_LABEL[d.code]}`];
  if (d.attendance?.checkIn) parts.push(`${fmtTime(d.attendance.checkIn, tz)} – ${d.attendance.checkOut ? fmtTime(d.attendance.checkOut, tz) : "no check-out"}`);
  if (d.attendance?.workedMinutes) parts.push(`worked ${fmtMinutes(d.attendance.workedMinutes)}`);
  if (d.attendance?.lateMinutes) parts.push(`late ${fmtMinutes(d.attendance.lateMinutes)}`);
  if (d.attendance?.overtimeMinutes) parts.push(`overtime ${fmtMinutes(d.attendance.overtimeMinutes)}`);
  if (d.leave) parts.push(`${d.leave.typeName}${d.leave.fraction === 0.5 ? " (half day)" : ""}`);
  if (d.holiday) parts.push(d.holiday);
  return parts.join(" · ");
}

/** Month picker (GET form) with previous / next links. `keep` carries the other query values. */
export function MonthNav({ tab, value, year, month, keep, children }: { tab: string; value: string; year: number; month: number; keep?: SP; children?: React.ReactNode }) {
  const href = (m: string) => {
    const q = new URLSearchParams({ tab, month: m });
    Object.entries(keep ?? {}).forEach(([k, v]) => v && q.set(k, v));
    return `/attendance?${q}`;
  };
  return (
    <FilterBar>
      <input type="hidden" name="tab" value={tab} />
      <Link href={href(shiftMonth(year, month, -1))} aria-label="Previous month" className={buttonClass("outline", "icon", "h-9 w-9")}><ChevronLeft className="h-4 w-4" /></Link>
      <Input type="month" name="month" defaultValue={value} className="w-44" aria-label="Month" />
      <Link href={href(shiftMonth(year, month, 1))} aria-label="Next month" className={buttonClass("outline", "icon", "h-9 w-9")}><ChevronRight className="h-4 w-4" /></Link>
      {children}
      <Button type="submit" variant="outline">Show</Button>
      <span className="ml-1 self-center text-sm font-medium text-ink">{monthLabelOf(year, month)}</span>
    </FilterBar>
  );
}

export type RequestRow = AttendanceRequest & { employee: { id: string; firstName: string; lastName: string; code: string; department: { name: string } | null } };

/** Regularisation requests. `mode` "mine" shows Cancel; "decide" shows Approve / Reject where `canDecide` allows. */
export function RequestsTable({ rows, tz, mode, canDecide }: { rows: RequestRow[]; tz: string; mode: "mine" | "decide"; canDecide?: (r: RequestRow) => boolean }) {
  return (
    <Table>
      <THead>
        <TR>
          {mode === "decide" && <TH>Employee</TH>}
          <TH>Date</TH><TH>Type</TH><TH>Requested time</TH><TH>Reason</TH><TH>Status</TH><TH className="text-right">Actions</TH>
        </TR>
      </THead>
      <TBody>
        {rows.map((r) => (
          <TR key={r.id}>
            {mode === "decide" && <TD><Person name={fullName(r.employee)} sub={[r.employee.code, r.employee.department?.name].filter(Boolean).join(" · ")} href={`/people/${r.employee.id}`} /></TD>}
            <TD className="whitespace-nowrap">{fmtDate(r.date)}<div className="text-xs text-muted">sent {fmtDateTime(r.createdAt, tz)}</div></TD>
            <TD className="whitespace-nowrap">{requestTypeLabel(r.type)}</TD>
            <TD className="whitespace-nowrap tabular-nums">
              {r.requestedIn || r.requestedOut ? `${r.requestedIn ? fmtTime(r.requestedIn, tz) : "—"} – ${r.requestedOut ? fmtTime(r.requestedOut, tz) : "—"}` : <span className="text-muted">Shift hours</span>}
            </TD>
            <TD className="max-w-xs"><span className="line-clamp-2 text-[13px]" title={r.reason}>{r.reason}</span></TD>
            <TD>
              <StatusBadge status={r.status} />
              {r.decidedByName && <div className="mt-0.5 text-xs text-muted">by {r.decidedByName}</div>}
              {r.decisionNote && <div className="mt-0.5 max-w-52 text-xs text-muted" title={r.decisionNote}>&ldquo;{r.decisionNote.slice(0, 80)}&rdquo;</div>}
            </TD>
            <TD className="text-right">
              <div className="flex justify-end gap-1.5">
                {mode === "mine" && r.status === "PENDING" && <ActionButton action={cancelRequest.bind(null, r.id)} confirm="Cancel this request?" variant="ghost">Cancel</ActionButton>}
                {mode === "decide" && r.status === "PENDING" && (canDecide ? canDecide(r) : true) && (
                  <>
                    <ActionButton action={approveRequest.bind(null, r.id)} variant="primary" confirm={`Approve this request and update attendance for ${fmtDate(r.date)}?`}>Approve</ActionButton>
                    <Modal trigger={<Button variant="outline" size="sm">Reject</Button>} title="Reject request" description={`${fullName(r.employee)} · ${requestTypeLabel(r.type)} · ${fmtDate(r.date)}`} size="sm">
                      <ActionForm action={rejectRequest.bind(null, r.id)} submitLabel="Reject request" submitVariant="danger">
                        <Field label="Reason for rejection" required><Textarea name="note" required maxLength={500} placeholder="Shown to the employee" /></Field>
                      </ActionForm>
                    </Modal>
                  </>
                )}
              </div>
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

/** Add / edit one attendance entry (admin). Pass `employee` to fix the person, or `employees` to choose one. */
export function EntryForm({ tz, date, employee, employees, day }: {
  tz: string; date: Date; employee?: { id: string; name: string }; employees?: { id: string; name: string; code: string }[]; day?: DayInfo;
}) {
  const att = day?.attendance ?? null;
  return (
    <ActionForm action={saveEntry} submitLabel="Save entry">
      {employee ? <input type="hidden" name="employeeId" value={employee.id} /> : (
        <Field label="Employee" required>
          <Select name="employeeId" required defaultValue="">
            <option value="" disabled>Select an employee</option>
            {(employees ?? []).map((e) => <option key={e.id} value={e.id}>{e.name} ({e.code})</option>)}
          </Select>
        </Field>
      )}
      <FormGrid cols={3}>
        <Field label="Date" required><Input type="date" name="date" required defaultValue={ymd(date)} readOnly={!!employee} /></Field>
        <Field label="Check in"><Input type="time" name="inTime" defaultValue={timeInTz(att?.checkIn, tz)} /></Field>
        <Field label="Check out"><Input type="time" name="outTime" defaultValue={timeInTz(att?.checkOut, tz)} /></Field>
      </FormGrid>
      <Field label="Status" hint="Automatic works out late / half day from the times and the shift. Absent ignores the times.">
        <Select name="status" defaultValue={att && !att.checkIn && att.status === "ABSENT" ? "ABSENT" : ""}>
          <option value="">Automatic (from times)</option>
          <option value="PRESENT">Present</option>
          <option value="LATE">Late</option>
          <option value="HALF_DAY">Half day</option>
          <option value="ABSENT">Absent</option>
        </Select>
      </Field>
      <Field label="Note"><Input name="note" maxLength={200} defaultValue={att?.note ?? ""} placeholder="Why this entry was added or changed" /></Field>
      <p className="text-xs text-muted">A check-out earlier than the check-in is treated as the next day (night shifts). The employee is notified of the change.</p>
    </ActionForm>
  );
}
