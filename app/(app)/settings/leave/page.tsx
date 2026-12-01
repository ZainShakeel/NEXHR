import type { LeaveType } from "@prisma/client";
import { CalendarRange, Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { MONTHS, monthName } from "@/lib/dates";
import { Badge, Button, Checkbox, EmptyState, Field, FormGrid, Input, PageHeader, Section, Select, StatusBadge, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { ACTIVE_STATUSES, getLeaveContext, leaveYearLabel, leaveYearRange } from "@/lib/leave/balances";
import { fmtRange } from "@/lib/leave/format";
import { TypeLabel } from "@/components/leave/bits";
import { allocateBalances, deleteLeaveType, saveLeaveType, saveLeaveYearStart, setLeaveTypeActive } from "./actions";

export const metadata = { title: "Leave policies" };

export default async function LeaveSettingsPage() {
  const s = await requireAdmin();
  const lc = await getLeaveContext(s.companyId, s.company.timezone);
  const [types, employeeCount, balanceCount] = await Promise.all([
    db.leaveType.findMany({ where: { companyId: s.companyId }, orderBy: [{ isActive: "desc" }, { name: "asc" }], include: { _count: { select: { requests: true } } } }),
    db.employee.count({ where: { companyId: s.companyId, status: { in: ACTIVE_STATUSES } } }),
    db.leaveBalance.count({ where: { year: lc.year, employee: { companyId: s.companyId, status: { in: ACTIVE_STATUSES } } } }),
  ]);
  const range = leaveYearRange(lc.year, lc.startMonth);
  const label = leaveYearLabel(lc.year, lc.startMonth);

  return (
    <>
      <PageHeader
        title="Leave policies"
        description="Leave types, entitlements and the rules employees must follow when applying."
        actions={
          <Modal trigger={<Button><Plus className="h-4 w-4" />Add leave type</Button>} title="Add leave type" size="lg">
            <LeaveTypeForm />
          </Modal>
        }
      />

      <div className="space-y-6">
        <Section title="Leave types" description="Deactivate a type to stop new requests while keeping its history." padded={false}>
          {types.length === 0 ? (
            <EmptyState icon={<CalendarRange />} title="No leave types yet" description="Add your first leave type (for example Annual, Sick or Casual leave) to start tracking leave." />
          ) : (
            <Table>
              <THead><TR><TH>Leave type</TH><TH className="text-right">Days / year</TH><TH>Accrual</TH><TH>Carry forward</TH><TH>Rules</TH><TH>Status</TH><TH /></TR></THead>
              <TBody>
                {types.map((t) => (
                  <TR key={t.id} className={t.isActive ? undefined : "opacity-70"}>
                    <TD>
                      <TypeLabel name={t.name} color={t.color} className="font-medium text-ink" />
                      <div className="pl-4 text-xs text-muted">{t.code} · {t.isPaid ? "Paid" : "Unpaid"}{t.applicableGender !== "ALL" && ` · ${t.applicableGender === "FEMALE" ? "Female" : "Male"} only`}</div>
                    </TD>
                    <TD className="text-right tabular-nums">{t.isPaid || t.daysPerYear > 0 ? t.daysPerYear : "No limit"}</TD>
                    <TD>{t.accrual === "MONTHLY" ? "Monthly" : "Yearly"}</TD>
                    <TD>{t.carryForward ? `Up to ${t.maxCarryForward} days` : <span className="text-muted">No</span>}</TD>
                    <TD>
                      <div className="flex max-w-[280px] flex-wrap gap-1">
                        {t.allowHalfDay && <Badge>Half day</Badge>}
                        {t.requiresAttachment && <Badge tone="amber">Attachment</Badge>}
                        {t.encashable && <Badge tone="green">Encashable</Badge>}
                        {t.minNoticeDays > 0 && <Badge tone="blue">{t.minNoticeDays}d notice</Badge>}
                        {t.maxConsecutiveDays != null && <Badge tone="purple">Max {t.maxConsecutiveDays}d</Badge>}
                        {t.availableAfterMonths > 0 && <Badge tone="brand">After {t.availableAfterMonths} mo</Badge>}
                      </div>
                    </TD>
                    <TD><StatusBadge status={t.isActive ? "ACTIVE" : "INACTIVE"} /></TD>
                    <TD>
                      <div className="flex items-center justify-end gap-1">
                        <Modal trigger={<Button variant="ghost" size="icon" title="Edit" aria-label={`Edit ${t.name}`}><Pencil className="h-4 w-4" /></Button>} title={`Edit ${t.name}`} size="lg">
                          <LeaveTypeForm type={t} />
                        </Modal>
                        {t._count.requests > 0 ? (
                          <ActionButton action={setLeaveTypeActive.bind(null, t.id, !t.isActive)} variant="ghost"
                            confirm={t.isActive ? `Deactivate ${t.name}? Employees will no longer be able to apply for it.` : undefined}>
                            {t.isActive ? "Deactivate" : "Activate"}
                          </ActionButton>
                        ) : (
                          <ActionButton action={deleteLeaveType.bind(null, t.id)} variant="ghost" size="icon" title="Delete"
                            confirm={`Delete ${t.name}? Its balances will be removed. This cannot be undone.`}>
                            <Trash2 className="h-4 w-4 text-red-600" />
                          </ActionButton>
                        )}
                      </div>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>

        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Leave year" description={`Current leave year ${label}: ${fmtRange(range.start, range.end)}`}>
            <ActionForm action={saveLeaveYearStart} submitLabel="Save" resetOnSuccess={false}>
              <Field label="Leave year starts in" hint="Balances are kept per leave year. Changing this affects which year new requests are counted in - existing balances are not moved.">
                <Select name="leaveYearStartMonth" defaultValue={lc.startMonth} key={lc.startMonth}>
                  {MONTHS.map((_, i) => <option key={i} value={i + 1}>{monthName(i + 1)}</option>)}
                </Select>
              </Field>
            </ActionForm>
          </Section>

          <Section title="Allocate balances" description={`Leave year ${label}`}>
            <p className="text-sm text-muted">
              Creates the missing balances for all <b className="font-semibold text-ink">{employeeCount}</b> active employees for every active leave type.
              Yearly types get the full quota (pro-rated for people who joined during the year), monthly types what has accrued so far, and
              carry-forward types bring over what was left last year. Existing balances are never changed, so it is safe to run again.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[13px] text-muted">{balanceCount} balance{balanceCount === 1 ? "" : "s"} exist for this year</span>
              <ActionButton action={allocateBalances} variant="primary" size="md" disabled={types.every((t) => !t.isActive)}
                confirm={`Allocate ${label} leave balances for ${employeeCount} employees?`}>
                Allocate balances
              </ActionButton>
            </div>
          </Section>
        </div>
      </div>
    </>
  );
}

function LeaveTypeForm({ type: t }: { type?: LeaveType }) {
  return (
    <ActionForm action={saveLeaveType} submitLabel={t ? "Save changes" : "Add leave type"}>
      {t && <input type="hidden" name="id" value={t.id} />}
      <FormGrid cols={3}>
        <Field label="Name" required className="sm:col-span-2 lg:col-span-1"><Input name="name" required maxLength={60} defaultValue={t?.name} placeholder="Annual Leave" /></Field>
        <Field label="Code" required hint="Short code, e.g. AL"><Input name="code" required maxLength={10} defaultValue={t?.code} placeholder="AL" className="uppercase" /></Field>
        <Field label="Colour"><Input type="color" name="color" defaultValue={t?.color ?? "#07845A"} className="h-9 p-1" /></Field>
      </FormGrid>
      <FormGrid cols={3}>
        <Field label="Days per year" hint="Entitlement for a full year"><Input type="number" name="daysPerYear" min={0} max={366} step={0.5} defaultValue={t?.daysPerYear ?? 0} /></Field>
        <Field label="Accrual" hint="Monthly adds 1/12 each month">
          <Select name="accrual" defaultValue={t?.accrual ?? "YEARLY"}>
            <option value="YEARLY">Yearly - full quota upfront</option>
            <option value="MONTHLY">Monthly - earned each month</option>
          </Select>
        </Field>
        <Field label="Applies to">
          <Select name="applicableGender" defaultValue={t?.applicableGender ?? "ALL"}>
            <option value="ALL">Everyone</option>
            <option value="FEMALE">Female employees</option>
            <option value="MALE">Male employees</option>
          </Select>
        </Field>
      </FormGrid>
      <FormGrid cols={3}>
        <Field label="Minimum notice (days)" hint="0 = can be back-dated"><Input type="number" name="minNoticeDays" min={0} max={365} step={1} defaultValue={t?.minNoticeDays ?? 0} /></Field>
        <Field label="Max days per request" hint="Empty = no limit"><Input type="number" name="maxConsecutiveDays" min={1} max={366} step={1} defaultValue={t?.maxConsecutiveDays ?? ""} /></Field>
        <Field label="Available after (months)" hint="Months of service required"><Input type="number" name="availableAfterMonths" min={0} max={120} step={1} defaultValue={t?.availableAfterMonths ?? 0} /></Field>
      </FormGrid>
      <div className="grid gap-x-6 gap-y-3 rounded-lg border border-line p-4 sm:grid-cols-2">
        <Checkbox name="isPaid" defaultChecked={t?.isPaid ?? true} label="Paid leave (limited by balance)" />
        <Checkbox name="allowHalfDay" defaultChecked={t?.allowHalfDay ?? true} label="Allow half days" />
        <Checkbox name="requiresAttachment" defaultChecked={t?.requiresAttachment ?? false} label="Requires an attachment" />
        <Checkbox name="encashable" defaultChecked={t?.encashable ?? false} label="Encashable" />
        <Checkbox name="carryForward" defaultChecked={t?.carryForward ?? false} label="Carry unused days forward" />
        <label className="flex items-center gap-2 text-sm text-ink">
          <span className="whitespace-nowrap">Carry forward up to</span>
          <Input type="number" name="maxCarryForward" min={0} max={366} step={0.5} defaultValue={t?.maxCarryForward ?? 0} className="w-20" aria-label="Maximum days carried forward" />
          <span>days</span>
        </label>
        <Checkbox name="isActive" defaultChecked={t?.isActive ?? true} label="Active (employees can apply)" />
      </div>
    </ActionForm>
  );
}
