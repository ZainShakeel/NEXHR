import Link from "next/link";
import { Lock, SlidersHorizontal } from "lucide-react";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { MONTHS, monthName, monthRange, today } from "@/lib/dates";
import { fullName, money } from "@/lib/format";
import { Badge, Button, Checkbox, EmptyState, Field, FilterBar, FormGrid, Input, Person, Section, Select, Table, TBody, TD, TH, THead, TR, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { bulkAdjustment, deleteAdjustment, saveAdjustment } from "@/app/(app)/payroll/actions";

const NAMES = ["Bonus", "Arrears", "Commission", "Incentive", "Eid bonus", "Fine", "Salary advance recovery", "Other"];

/** Admin: one-off earnings / deductions for a payroll month. */
export async function AdjustmentsTab({ s, sp }: { s: Session; sp: Record<string, string | undefined> }) {
  const cur = s.company.currency;
  const now = today(s.company.timezone);
  const m = Math.min(12, Math.max(1, Number(sp.m) || now.getUTCMonth() + 1));
  const y = Math.min(2100, Math.max(2000, Number(sp.y) || now.getUTCFullYear()));
  const { start, end } = monthRange(y, m);
  const [rows, employees, departments, run] = await Promise.all([
    db.payrollAdjustment.findMany({
      where: { companyId: s.companyId, month: m, year: y }, orderBy: [{ createdAt: "desc" }],
      include: { employee: { select: { id: true, firstName: true, lastName: true, code: true } }, payslip: { select: { id: true } } },
    }),
    db.employee.findMany({
      where: { companyId: s.companyId, joinDate: { lte: end }, OR: [{ exitDate: null }, { exitDate: { gte: start } }] },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true, code: true },
    }),
    db.department.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.payrollRun.findUnique({ where: { companyId_month_year: { companyId: s.companyId, month: m, year: y } }, select: { id: true, status: true } }),
  ]);
  const locked = !!run && run.status !== "DRAFT";
  const label = `${monthName(m)} ${y}`;
  const earn = rows.filter((r) => r.type === "EARNING").reduce((a, r) => a + r.amount, 0);
  const ded = rows.filter((r) => r.type === "DEDUCTION").reduce((a, r) => a + r.amount, 0);

  const commonFields = (d?: { type: string; name: string; taxable: boolean; note: string | null }) => (
    <>
      <FormGrid>
        <Field label="Type" required>
          <Select name="type" defaultValue={d?.type ?? "EARNING"}><option value="EARNING">Earning (adds to pay)</option><option value="DEDUCTION">Deduction (reduces pay)</option></Select>
        </Field>
        <Field label="Name" required hint="Shown on the payslip">
          <Input name="name" required maxLength={60} list="adjustment-names" defaultValue={d?.name} placeholder="e.g. Bonus, Arrears, Fine" />
        </Field>
      </FormGrid>
      <datalist id="adjustment-names">{NAMES.map((n) => <option key={n} value={n} />)}</datalist>
    </>
  );
  const tailFields = (d?: { taxable: boolean; note: string | null }) => (
    <>
      <Checkbox name="taxable" defaultChecked={d ? d.taxable : true} label="Taxable (earnings only; counts towards income tax)" />
      <Field label="Note"><Textarea name="note" rows={2} maxLength={300} defaultValue={d?.note ?? ""} /></Field>
      <input type="hidden" name="month" value={m} /><input type="hidden" name="year" value={y} />
    </>
  );
  const employeeSelect = (value?: string) => (
    <Field label="Employee" required>
      <Select name="employeeId" required defaultValue={value ?? ""}>
        <option value="" disabled>Select employee</option>
        {employees.map((e) => <option key={e.id} value={e.id}>{fullName(e)} ({e.code})</option>)}
      </Select>
    </Field>
  );

  return (
    <>
      <FilterBar action="/payroll">
        <input type="hidden" name="tab" value="adjustments" />
        <Field label="Month"><AutoSubmitSelect name="m" defaultValue={String(m)}>{MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</AutoSubmitSelect></Field>
        <Field label="Year"><Input name="y" type="number" min={2000} max={2100} defaultValue={y} className="w-24" /></Field>
        <Button type="submit" variant="outline">Show</Button>
      </FilterBar>

      {run && (
        <div className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm ${locked ? "border-line bg-white text-muted" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          <span className="flex items-center gap-2">
            {locked && <Lock className="h-4 w-4 shrink-0" />}
            {locked ? `Payroll for ${label} is ${run.status.toLowerCase()}, so its adjustments are read-only.` : `A draft payroll exists for ${label}. Recalculate it after changing adjustments.`}
          </span>
          <Link href={`/payroll/runs/${run.id}`} className="font-medium underline underline-offset-2">Open payroll</Link>
        </div>
      )}

      <Section
        title={`Adjustments for ${label}`}
        description={rows.length ? `${rows.length} item${rows.length === 1 ? "" : "s"} · earnings ${money(earn, cur)} · deductions ${money(ded, cur)}` : "One-off earnings and deductions picked up by the payroll run"}
        padded={false}
        actions={!locked && (
          <>
            <Modal trigger={<Button variant="outline">Bulk add</Button>} title={`Bulk adjustment for ${label}`} description="Adds the same earning or deduction for every employee, or for one department.">
              <ActionForm action={bulkAdjustment} submitLabel="Add for all selected">
                <Field label="Apply to" required>
                  <Select name="departmentId" defaultValue=""><option value="">All employees</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name} department</option>)}</Select>
                </Field>
                {commonFields()}
                <FormGrid>
                  <Field label="Amount type" required>
                    <Select name="mode" defaultValue="FIXED"><option value="FIXED">Fixed amount ({cur})</option><option value="PERCENT">Percent of basic salary</option></Select>
                  </Field>
                  <Field label="Amount / percent" required hint="e.g. 5000, or 50 for 50% of basic"><Input name="value" type="number" min={0.01} step="0.01" required /></Field>
                </FormGrid>
                {tailFields()}
              </ActionForm>
            </Modal>
            <Modal trigger={<Button>Add adjustment</Button>} title={`Add adjustment for ${label}`}>
              <ActionForm action={saveAdjustment} submitLabel="Add">
                {employeeSelect()}
                {commonFields()}
                <Field label={`Amount (${cur})`} required><Input name="amount" type="number" min={0.01} step="0.01" required /></Field>
                {tailFields()}
              </ActionForm>
            </Modal>
          </>
        )}
      >
        {rows.length === 0 ? (
          <EmptyState icon={<SlidersHorizontal />} title={`No adjustments for ${label}`} description={locked ? "This payroll is locked." : "Add a bonus, arrears, a fine or any other one-off amount. It is included the next time payroll is generated for this month."} />
        ) : (
          <Table>
            <THead><TR><TH>Employee</TH><TH>Type</TH><TH>Name</TH><TH className="text-right">Amount</TH><TH>Taxable</TH><TH>Note</TH><TH>Payroll</TH><TH /></TR></THead>
            <TBody>
              {rows.map((r) => {
                const readOnly = locked;
                return (
                  <TR key={r.id}>
                    <TD><Person name={fullName(r.employee)} sub={r.employee.code} href={`/people/${r.employee.id}`} size={28} /></TD>
                    <TD><Badge tone={r.type === "EARNING" ? "green" : "red"}>{r.type === "EARNING" ? "Earning" : "Deduction"}</Badge></TD>
                    <TD className="font-medium text-ink">{r.name}</TD>
                    <TD className="text-right tabular-nums">{money(r.amount, cur)}</TD>
                    <TD className="text-muted">{r.type === "EARNING" ? (r.taxable ? "Yes" : "No") : "—"}</TD>
                    <TD className="max-w-[220px] truncate text-muted" >{r.note ?? "—"}</TD>
                    <TD>{r.payslip ? <Link href={`/payroll/payslips/${r.payslip.id}`} className="text-brand-700 hover:underline">{locked ? "On payslip" : "In draft"}</Link> : <span className="text-muted">{locked ? "Not included" : "Pending"}</span>}</TD>
                    <TD>
                      {readOnly ? <span className="flex justify-end text-muted" title="Locked"><Lock className="h-4 w-4" /></span> : (
                        <div className="flex justify-end gap-1">
                          <Modal trigger={<Button variant="ghost" size="sm">Edit</Button>} title="Edit adjustment">
                            <ActionForm action={saveAdjustment} resetOnSuccess={false}>
                              <input type="hidden" name="id" value={r.id} />
                              {employeeSelect(r.employeeId)}
                              {commonFields(r)}
                              <Field label={`Amount (${cur})`} required><Input name="amount" type="number" min={0.01} step="0.01" required defaultValue={r.amount} /></Field>
                              {tailFields(r)}
                            </ActionForm>
                          </Modal>
                          <ActionButton action={deleteAdjustment.bind(null, r.id)} confirm={`Delete "${r.name}" for ${fullName(r.employee)}?`} variant="ghost">Delete</ActionButton>
                        </div>
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Section>
    </>
  );
}
