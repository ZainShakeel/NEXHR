import type { Shift } from "@prisma/client";
import { CalendarDays, Clock } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import type { Session } from "@/lib/session";
import { dateOnly, fmtDate, today, ymd } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { Badge, Button, Checkbox, EmptyState, Field, FilterBar, FormGrid, Input, PageHeader, Section, Select, Table, TBody, TD, TH, THead, TR, Tabs } from "@/components/ui";
import { ActionButton, ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { DEFAULT_POLICY } from "@/lib/attendance/engine";
import { addPakistanHolidays, assignShift, deleteHoliday, deleteShift, saveHoliday, savePolicy, saveShift } from "./actions";

export const metadata = { title: "Attendance & shifts" };
type SP = Record<string, string | undefined>;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default async function AttendanceSettingsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const tab = sp.tab === "holidays" || sp.tab === "policy" ? sp.tab : "shifts";
  return (<>
    <PageHeader title="Attendance & shifts" description="Shifts, public holidays and the rules used to work out late arrivals, half days and overtime" />
    <Tabs base="/settings/attendance" active={tab} tabs={[{ key: "shifts", label: "Shifts" }, { key: "holidays", label: "Holidays" }, { key: "policy", label: "Policy" }]} />
    {tab === "shifts" && <ShiftsTab s={s} />}
    {tab === "holidays" && <HolidaysTab s={s} sp={sp} />}
    {tab === "policy" && <PolicyTab s={s} />}
  </>);
}

// ── Shifts ──

function ShiftForm({ shift, graceDefault }: { shift?: Shift; graceDefault: number }) {
  return (
    <ActionForm action={saveShift} submitLabel={shift ? "Save shift" : "Add shift"}>
      {shift && <input type="hidden" name="id" value={shift.id} />}
      <Field label="Shift name" required><Input name="name" required maxLength={60} defaultValue={shift?.name} placeholder="e.g. General, Evening, Night" /></Field>
      <FormGrid cols={2}>
        <Field label="Start time" required><Input type="time" name="startTime" required defaultValue={shift?.startTime ?? "09:00"} /></Field>
        <Field label="End time" required hint="Earlier than the start time means the shift ends the next day."><Input type="time" name="endTime" required defaultValue={shift?.endTime ?? "18:00"} /></Field>
        <Field label="Break (minutes)" hint="Deducted from worked time on days longer than 5 hours."><Input type="number" name="breakMinutes" min={0} max={240} defaultValue={shift?.breakMinutes ?? 60} /></Field>
        <Field label="Late grace (minutes)" hint={`Leave empty to use the company grace (${graceDefault} min).`}><Input type="number" name="graceMinutes" min={0} max={180} defaultValue={shift?.graceMinutes ?? ""} /></Field>
      </FormGrid>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Checkbox name="isNight" label="Night shift" defaultChecked={shift?.isNight} />
        <Checkbox name="isDefault" label="Default shift for the company" defaultChecked={shift?.isDefault} />
        {shift && <Checkbox name="isActive" label="Active" defaultChecked={shift.isActive} />}
      </div>
      <p className="text-xs text-muted">Employees without a shift follow the default shift. Only one shift can be the default.</p>
    </ActionForm>
  );
}

async function ShiftsTab({ s }: { s: Session }) {
  const [shifts, settings, departments, employees] = await Promise.all([
    db.shift.findMany({ where: { companyId: s.companyId }, include: { _count: { select: { employees: true } } }, orderBy: [{ isActive: "desc" }, { isDefault: "desc" }, { startTime: "asc" }] }),
    db.companySettings.findUnique({ where: { companyId: s.companyId }, select: { lateGraceMinutes: true } }),
    db.department.findMany({ where: { companyId: s.companyId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.employee.findMany({
      where: { companyId: s.companyId, status: { in: ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] } },
      select: { id: true, firstName: true, lastName: true, code: true, shiftId: true, department: { select: { name: true } } },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
  ]);
  const grace = settings?.lateGraceMinutes ?? DEFAULT_POLICY.lateGraceMinutes;
  const unassigned = employees.filter((e) => !e.shiftId).length;
  const hasDefault = shifts.some((x) => x.isDefault && x.isActive);
  const activeShifts = shifts.filter((x) => x.isActive);
  const shiftName = new Map(shifts.map((x) => [x.id, x.name]));

  const assignModal = (
    <Modal trigger={<Button variant="outline">Assign shift</Button>} title="Assign shift" description="Move a department, the whole company or selected employees to a shift." size="lg">
      <ActionForm action={assignShift} submitLabel="Assign">
        <FormGrid cols={2}>
          <Field label="Shift" required>
            <Select name="shiftId" defaultValue={activeShifts[0]?.id ?? ""}>
              {activeShifts.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.startTime} – {x.endTime})</option>)}
              <option value="">No shift (follow the company default)</option>
            </Select>
          </Field>
          <Field label="Department" hint="Ignored when employees are ticked below.">
            <Select name="departmentId" defaultValue="">
              <option value="">Choose…</option>
              <option value="ALL">All employees</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
        </FormGrid>
        <div>
          <div className="mb-1 text-[13px] font-medium text-ink">Or pick specific employees</div>
          {employees.length === 0 ? <p className="text-[13px] text-muted">There are no active employees yet.</p> : (
            <div className="max-h-64 overflow-y-auto rounded-lg border border-line">
              {employees.map((e) => (
                <label key={e.id} className="flex cursor-pointer items-center gap-3 border-b border-line px-3 py-2 text-sm last:border-b-0 hover:bg-canvas/60">
                  <input type="checkbox" name="employeeIds" value={e.id} className="h-4 w-4 rounded border-line accent-brand-600" />
                  <span className="min-w-0 flex-1 truncate text-ink">{fullName(e)} <span className="text-muted">· {e.code}{e.department ? ` · ${e.department.name}` : ""}</span></span>
                  <span className="shrink-0 text-xs text-muted">{e.shiftId ? shiftName.get(e.shiftId) ?? "—" : "Default"}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </ActionForm>
    </Modal>
  );

  return (
    <Section padded={false} title="Shifts"
      description={`${unassigned} active employee${unassigned === 1 ? "" : "s"} without a shift follow${unassigned === 1 ? "s" : ""} ${hasDefault ? "the default shift" : "09:00 – 18:00 (no default shift is set)"}.`}
      actions={<>
        {assignModal}
        <Modal trigger={<Button>Add shift</Button>} title="Add shift"><ShiftForm graceDefault={grace} /></Modal>
      </>}>
      {shifts.length === 0 ? <EmptyState icon={<Clock />} title="No shifts yet" description="Without a shift everyone is expected 09:00 – 18:00 with a one hour break. Add a shift to change that." /> : (
        <Table>
          <THead><TR><TH>Shift</TH><TH>Timing</TH><TH>Break</TH><TH>Late grace</TH><TH>Employees</TH><TH>Status</TH><TH className="text-right">Actions</TH></TR></THead>
          <TBody>
            {shifts.map((x) => (
              <TR key={x.id}>
                <TD>
                  <span className="font-medium text-ink">{x.name}</span>
                  {x.isDefault && <Badge tone="brand" className="ml-2">Default</Badge>}
                  {x.isNight && <Badge tone="purple" className="ml-2">Night</Badge>}
                </TD>
                <TD className="whitespace-nowrap tabular-nums">{x.startTime} – {x.endTime}{x.endTime <= x.startTime && <span className="ml-1 text-xs text-muted">(+1 day)</span>}</TD>
                <TD className="whitespace-nowrap">{x.breakMinutes} min</TD>
                <TD className="whitespace-nowrap">{x.graceMinutes != null ? `${x.graceMinutes} min` : <span className="text-muted">Company ({grace} min)</span>}</TD>
                <TD className="tabular-nums">{x._count.employees}{x.isDefault && unassigned > 0 && <span className="ml-1 text-xs text-muted">+ {unassigned} by default</span>}</TD>
                <TD>{x.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</TD>
                <TD className="text-right">
                  <div className="flex justify-end gap-1.5">
                    <Modal trigger={<Button variant="outline" size="sm">Edit</Button>} title={`Edit shift — ${x.name}`}><ShiftForm shift={x} graceDefault={grace} /></Modal>
                    <ActionButton action={deleteShift.bind(null, x.id)} variant="ghost" confirm={`Delete the ${x.name} shift?`}>Delete</ActionButton>
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Section>
  );
}

// ── Holidays ──

function HolidayForm({ holiday, branches, defaultDate }: { holiday?: { id: string; name: string; date: Date; branchId: string | null; isOptional: boolean }; branches: { id: string; name: string }[]; defaultDate: string }) {
  return (
    <ActionForm action={saveHoliday} submitLabel={holiday ? "Save holiday" : "Add holiday"}>
      {holiday && <input type="hidden" name="id" value={holiday.id} />}
      <Field label="Holiday name" required><Input name="name" required maxLength={80} defaultValue={holiday?.name} placeholder="e.g. Eid ul Fitr" /></Field>
      <FormGrid cols={2}>
        <Field label="Date" required><Input type="date" name="date" required defaultValue={holiday ? ymd(holiday.date) : defaultDate} /></Field>
        <Field label="Applies to">
          <Select name="branchId" defaultValue={holiday?.branchId ?? ""}>
            <option value="">All branches</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        </Field>
      </FormGrid>
      <Checkbox name="isOptional" label="Optional holiday (shown as optional in the calendar)" defaultChecked={holiday?.isOptional} />
      <p className="text-xs text-muted">For a holiday that lasts several days, add one entry per day.</p>
    </ActionForm>
  );
}

async function HolidaysTab({ s, sp }: { s: Session; sp: SP }) {
  const t = today(s.company.timezone);
  const thisYear = t.getUTCFullYear();
  const y = Number(sp.year);
  const year = Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : thisYear;
  const [holidays, branches] = await Promise.all([
    db.holiday.findMany({ where: { companyId: s.companyId, date: { gte: dateOnly(year, 1, 1), lte: dateOnly(year, 12, 31) } }, include: { branch: { select: { name: true } } }, orderBy: [{ date: "asc" }, { name: "asc" }] }),
    db.branch.findMany({ where: { companyId: s.companyId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const years = [...new Set([thisYear - 1, thisYear, thisYear + 1, thisYear + 2, year])].sort();
  const defaultDate = year === thisYear ? ymd(t) : `${year}-01-01`;

  return (
    <div>
      <FilterBar>
        <input type="hidden" name="tab" value="holidays" />
        <AutoSubmitSelect name="year" defaultValue={String(year)} aria-label="Year">
          {years.map((v) => <option key={v} value={v}>{v}</option>)}
        </AutoSubmitSelect>
      </FilterBar>
      <Section padded={false} title={`Holidays in ${year}`} description={`${holidays.length} holiday${holidays.length === 1 ? "" : "s"}. Holidays are days off for everyone in the branch and are never counted as absent.`}
        actions={<>
          <ActionButton action={addPakistanHolidays.bind(null, year)} variant="outline" size="md" confirm={`Add the fixed-date Pakistan public holidays for ${year}? Dates that already have a holiday are skipped.`}>Add Pakistan public holidays</ActionButton>
          <Modal trigger={<Button>Add holiday</Button>} title="Add holiday"><HolidayForm branches={branches} defaultDate={defaultDate} /></Modal>
        </>}>
        {holidays.length === 0 ? <EmptyState icon={<CalendarDays />} title={`No holidays for ${year}`} description="Add them one by one, or start with the Pakistan public holidays." /> : (
          <Table>
            <THead><TR><TH>Date</TH><TH>Day</TH><TH>Holiday</TH><TH>Applies to</TH><TH className="text-right">Actions</TH></TR></THead>
            <TBody>
              {holidays.map((h) => (
                <TR key={h.id}>
                  <TD className="whitespace-nowrap font-medium text-ink">{fmtDate(h.date)}{h.date < t && <span className="ml-2 text-xs font-normal text-muted">past</span>}</TD>
                  <TD className="whitespace-nowrap text-muted">{DAYS[h.date.getUTCDay()]}</TD>
                  <TD>{h.name}{h.isOptional && <Badge tone="amber" className="ml-2">Optional</Badge>}</TD>
                  <TD className="whitespace-nowrap">{h.branch?.name ?? "All branches"}</TD>
                  <TD className="text-right">
                    <div className="flex justify-end gap-1.5">
                      <Modal trigger={<Button variant="outline" size="sm">Edit</Button>} title="Edit holiday"><HolidayForm holiday={h} branches={branches} defaultDate={defaultDate} /></Modal>
                      <ActionButton action={deleteHoliday.bind(null, h.id)} variant="ghost" confirm={`Delete ${h.name} (${fmtDate(h.date)})?`}>Delete</ActionButton>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <div className="border-t border-line bg-canvas/50 px-5 py-3 text-[13px] text-muted">
          The helper adds the fixed-date national holidays: Kashmir Day (5 Feb), Pakistan Day (23 Mar), Labour Day (1 May), Independence Day (14 Aug), Iqbal Day (9 Nov) and Quaid-e-Azam Day (25 Dec).
          Eid ul Fitr, Eid ul Adha, Ashura, Eid Milad un Nabi and other Islamic holidays follow the moon and change every year — add them manually once the dates are announced.
        </div>
      </Section>
    </div>
  );
}

// ── Policy ──

function Toggle({ name, label, hint, checked }: { name: string; label: string; hint: string; checked: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 hover:bg-canvas/50">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-0.5 h-4 w-4 rounded border-line accent-brand-600" />
      <span><span className="block text-sm font-medium text-ink">{label}</span><span className="block text-[13px] text-muted">{hint}</span></span>
    </label>
  );
}

async function PolicyTab({ s }: { s: Session }) {
  const p = (await db.companySettings.findUnique({ where: { companyId: s.companyId } })) ?? DEFAULT_POLICY;
  return (
    <Section title="Attendance policy" description="Applies to every punch from now on. Past records keep the values they were saved with.">
      <ActionForm action={savePolicy} submitLabel="Save policy" resetOnSuccess={false} className="space-y-6">
        <div>
          <div className="mb-2 text-[13px] font-medium text-ink">Weekly days off</div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {DAYS.map((d, i) => <Checkbox key={d} name="weekendDays" value={i} label={d} defaultChecked={p.weekendDays.includes(i)} />)}
          </div>
          <p className="mt-1.5 text-xs text-muted">Days off are never counted as absent. Time worked on a day off is recorded as overtime.</p>
        </div>
        <FormGrid cols={2}>
          <Field label="Working hours per day" hint="Standard day length, used for hourly and overtime rates.">
            <Input type="number" name="workingHoursPerDay" min={1} max={24} step={0.5} defaultValue={p.workingHoursPerDay} />
          </Field>
          <Field label="Late grace (minutes)" hint="Arriving within this many minutes of the shift start is not late. A shift can set its own grace.">
            <Input type="number" name="lateGraceMinutes" min={0} max={180} defaultValue={p.lateGraceMinutes} />
          </Field>
          <Field label="Half day below (minutes worked)" hint="A day with less worked time than this is recorded as a half day.">
            <Input type="number" name="halfDayBelowMinutes" min={0} max={720} defaultValue={p.halfDayBelowMinutes} />
          </Field>
          <Field label="Minimum overtime (minutes)" hint="Time after the shift end counts as overtime only from this many minutes.">
            <Input type="number" name="overtimeMinMinutes" min={0} max={480} defaultValue={p.overtimeMinMinutes} />
          </Field>
        </FormGrid>
        <div className="grid gap-3 sm:grid-cols-2">
          <Toggle name="geofenceRequired" checked={p.geofenceRequired} label="Require office location for check-in" hint="On-site employees must be within their branch radius. Needs latitude / longitude on the branch." />
          <Toggle name="allowRemoteCheckIn" checked={p.allowRemoteCheckIn} label="Allow remote check-in" hint="Remote and hybrid employees can check in from anywhere even when the office location is required." />
          <Toggle name="autoCheckoutEnabled" checked={p.autoCheckoutEnabled} label="Automatic check-out" hint="A forgotten check-out is closed overnight at the shift end time." />
          <Toggle name="overtimeEnabled" checked={p.overtimeEnabled} label="Record overtime" hint="Overtime still has to be approved under Attendance → Overtime before payroll pays it." />
        </div>
      </ActionForm>
    </Section>
  );
}
