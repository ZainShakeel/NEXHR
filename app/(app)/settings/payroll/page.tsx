import { Coins, Info } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { fiscalYearOf, MONTHS, today } from "@/lib/dates";
import { num } from "@/lib/format";
import { Badge, Button, Checkbox, EmptyState, Field, FormGrid, Input, PageHeader, Section, Select, Table, Tabs, TBody, TD, TH, THead, TR } from "@/components/ui";
import { ActionButton, ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { TaxSlabEditor } from "@/components/payroll/TaxSlabEditor";
import { payrollSettings } from "@/lib/payroll/queries";
import { copyTaxSlabs, deleteComponent, saveComponent, savePayrollPolicy, toggleComponent } from "./actions";

export const metadata = { title: "Payroll & tax settings" };

export default async function PayrollSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const tab = ["components", "tax", "policy"].includes(sp.tab ?? "") ? sp.tab! : "components";
  return (
    <>
      <PageHeader title="Payroll & tax" description="Salary components, income-tax slabs and the rules the payroll engine follows" />
      <Tabs base="/settings/payroll" active={tab} tabs={[{ key: "components", label: "Salary components" }, { key: "tax", label: "Tax slabs" }, { key: "policy", label: "Policy" }]} />
      {tab === "components" && <ComponentsTab companyId={s.companyId} currency={s.company.currency} />}
      {tab === "tax" && <TaxTab companyId={s.companyId} currency={s.company.currency} timezone={s.company.timezone} fy={sp.fy} />}
      {tab === "policy" && <PolicyTab companyId={s.companyId} currency={s.company.currency} />}
    </>
  );
}

// ───────────── Salary components ─────────────

type ComponentRow = { id: string; name: string; code: string; type: string; calcType: string; defaultValue: number; taxable: boolean; isActive: boolean; sortOrder: number };

function ComponentForm({ c, currency, nextSort, locked }: { c?: ComponentRow; currency: string; nextSort: number; locked?: boolean }) {
  return (
    <ActionForm action={saveComponent} resetOnSuccess={!c}>
      {c && <input type="hidden" name="id" value={c.id} />}
      <FormGrid>
        <Field label="Name" required><Input name="name" required maxLength={60} defaultValue={c?.name} placeholder="e.g. Fuel Allowance" /></Field>
        <Field label="Code" required hint={locked ? "Used in salary structures, cannot be changed" : "Short unique code, e.g. FUEL"}>
          <Input name="code" required maxLength={12} defaultValue={c?.code} readOnly={locked} className="uppercase" placeholder="FUEL" />
        </Field>
        <Field label="Type" required hint={locked ? "Used in salary structures, cannot be changed" : undefined}>
          {locked ? (<><input type="hidden" name="type" value={c!.type} /><Input value={c!.type === "EARNING" ? "Earning (allowance)" : "Deduction"} readOnly disabled /></>) : (
            <Select name="type" defaultValue={c?.type ?? "EARNING"}><option value="EARNING">Earning (allowance)</option><option value="DEDUCTION">Deduction</option></Select>
          )}
        </Field>
        <Field label="Calculation" required>
          <Select name="calcType" defaultValue={c?.calcType ?? "FIXED"}><option value="FIXED">Fixed amount ({currency})</option><option value="PERCENT_OF_BASIC">Percent of basic salary</option></Select>
        </Field>
        <Field label="Default value" hint="Amount or percent used to pre-fill a new salary. 0 = no default">
          <Input name="defaultValue" type="number" min={0} step="0.01" defaultValue={c?.defaultValue ?? 0} />
        </Field>
        <Field label="Sort order" hint="Lower numbers appear first on the payslip"><Input name="sortOrder" type="number" step="1" defaultValue={c?.sortOrder ?? nextSort} /></Field>
      </FormGrid>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Checkbox name="taxable" defaultChecked={c ? c.taxable : true} label="Taxable (earnings only)" />
        <Checkbox name="isActive" defaultChecked={c ? c.isActive : true} label="Active (offered when setting salaries)" />
      </div>
    </ActionForm>
  );
}

async function ComponentsTab({ companyId, currency }: { companyId: string; currency: string }) {
  const rows = await db.salaryComponent.findMany({ where: { companyId }, orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { lines: true } } } });
  const nextSort = rows.reduce((a, r) => Math.max(a, r.sortOrder), 0) + 1;
  return (
    <Section title="Salary components" description="Basic salary is built in. Add the allowances and recurring deductions your salary structures use."
      actions={<Modal trigger={<Button>Add component</Button>} title="Add salary component" size="lg"><ComponentForm currency={currency} nextSort={nextSort} /></Modal>} padded={false}>
      {rows.length === 0 ? (
        <EmptyState icon={<Coins />} title="No salary components" description="Add allowances such as house rent, medical or conveyance, and recurring deductions." />
      ) : (
        <Table>
          <THead><TR><TH>Name</TH><TH>Code</TH><TH>Type</TH><TH>Calculation</TH><TH className="text-right">Default</TH><TH>Taxable</TH><TH>Status</TH><TH className="text-right">In use</TH><TH /></TR></THead>
          <TBody>
            {rows.map((c) => (
              <TR key={c.id} className={c.isActive ? undefined : "opacity-60"}>
                <TD className="font-medium text-ink">{c.name}</TD>
                <TD><code className="rounded bg-canvas px-1.5 py-0.5 text-xs">{c.code}</code></TD>
                <TD><Badge tone={c.type === "EARNING" ? "green" : "red"}>{c.type === "EARNING" ? "Earning" : "Deduction"}</Badge></TD>
                <TD className="text-muted">{c.calcType === "PERCENT_OF_BASIC" ? "% of basic" : "Fixed"}</TD>
                <TD className="text-right tabular-nums">{c.defaultValue > 0 ? (c.calcType === "PERCENT_OF_BASIC" ? `${num(c.defaultValue, 2)}%` : num(c.defaultValue, 2)) : "—"}</TD>
                <TD className="text-muted">{c.type === "EARNING" ? (c.taxable ? "Yes" : "No") : "—"}</TD>
                <TD><Badge tone={c.isActive ? "green" : "gray"}>{c.isActive ? "Active" : "Inactive"}</Badge></TD>
                <TD className="text-right tabular-nums text-muted">{c._count.lines}</TD>
                <TD>
                  <div className="flex justify-end gap-1">
                    <Modal trigger={<Button variant="ghost" size="sm">Edit</Button>} title={`Edit ${c.name}`} size="lg"><ComponentForm c={c} currency={currency} nextSort={nextSort} locked={c._count.lines > 0} /></Modal>
                    {c._count.lines > 0
                      ? <ActionButton action={toggleComponent.bind(null, c.id)} variant="ghost" title={c.isActive ? "In use, so it can only be deactivated" : undefined}>{c.isActive ? "Deactivate" : "Activate"}</ActionButton>
                      : <ActionButton action={deleteComponent.bind(null, c.id)} variant="ghost" confirm={`Delete the component "${c.name}"?`}>Delete</ActionButton>}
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

// ───────────── Tax slabs ─────────────

async function TaxTab({ companyId, currency, timezone, fy }: { companyId: string; currency: string; timezone: string; fy?: string }) {
  const [settings, all] = await Promise.all([payrollSettings(companyId), db.taxSlab.findMany({ where: { companyId }, orderBy: { minIncome: "asc" } })]);
  const now = today(timezone);
  const y = now.getUTCFullYear(), m = now.getUTCMonth() + 1;
  const currentFy = fiscalYearOf(y, m, settings.fiscalYearStartMonth);
  const nextFy = fiscalYearOf(y + 1, m, settings.fiscalYearStartMonth);
  const saved = [...new Set(all.map((r) => r.fiscalYear))];
  const years = [...new Set([...saved, currentFy, nextFy])].sort().reverse();
  const active = fy && years.includes(fy) ? fy : currentFy;
  const slabs = all.filter((r) => r.fiscalYear === active).map((r) => ({ minIncome: r.minIncome, maxIncome: r.maxIncome, fixedTax: r.fixedTax, ratePercent: r.ratePercent }));
  const sources = saved.filter((x) => x !== active).sort().reverse();

  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[13px] text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p>New workspaces start with the salaried-individual slabs for <strong>FY 2025-26</strong>. Tax rates change with every Finance Act, so verify the slabs for each fiscal year against the current Finance Act / FBR notification before approving payroll. If a fiscal year has no slabs, payroll falls back to the most recent year and shows a warning on the run.</p>
      </div>
      <Section
        title={`Income-tax slabs: FY ${active}`}
        description={`${slabs.length ? `${slabs.length} slabs` : "No slabs saved yet"}${active === currentFy ? " · current fiscal year" : ""} · fiscal year starts in ${MONTHS[settings.fiscalYearStartMonth - 1]}`}
        actions={
          <>
            <form method="get" action="/settings/payroll">
              <input type="hidden" name="tab" value="tax" />
              <AutoSubmitSelect name="fy" defaultValue={active} aria-label="Fiscal year">{years.map((x) => <option key={x} value={x}>FY {x}{saved.includes(x) ? "" : " (no slabs)"}</option>)}</AutoSubmitSelect>
            </form>
            {sources.length > 0 && (
              <Modal trigger={<Button variant="outline">Copy from another fiscal year</Button>} title={`Copy slabs into FY ${active}`} description={slabs.length ? `The ${slabs.length} slabs currently saved for ${active} will be replaced.` : undefined} size="sm">
                <ActionForm action={copyTaxSlabs} submitLabel="Copy slabs">
                  <input type="hidden" name="to" value={active} />
                  <Field label="Copy from" required><Select name="from" defaultValue={sources[0]}>{sources.map((x) => <option key={x} value={x}>FY {x}</option>)}</Select></Field>
                </ActionForm>
              </Modal>
            )}
          </>
        }
      >
        <TaxSlabEditor key={`${active}:${JSON.stringify(slabs)}`} fiscalYear={active} initial={slabs} currency={currency} />
      </Section>
    </div>
  );
}

// ───────────── Policy ─────────────

async function PolicyTab({ companyId, currency }: { companyId: string; currency: string }) {
  const st = await payrollSettings(companyId);
  const group = (title: string, description: string, children: React.ReactNode) => (
    <div className="grid gap-4 border-b border-line py-5 first:pt-0 last:border-b-0 lg:grid-cols-[240px_1fr]">
      <div><div className="text-sm font-semibold text-ink">{title}</div><p className="mt-0.5 text-[13px] text-muted">{description}</p></div>
      <div className="space-y-4">{children}</div>
    </div>
  );
  return (
    <Section title="Payroll policy" description="These rules are applied every time payroll is generated or recalculated">
      <ActionForm action={savePayrollPolicy} submitLabel="Save policy" resetOnSuccess={false}>
        <div>
          {group("Pay cycle", "When salaries are paid and how one day of salary is worked out.", (
            <FormGrid>
              <Field label="Pay day (day of month)" required hint="Admins are reminded two days before"><Input name="payDay" type="number" min={1} max={31} step={1} required defaultValue={st.payDay} /></Field>
              <Field label="Per-day salary basis" required hint="Monthly gross is divided by this to price absences, unpaid leave and overtime">
                <Select name="perDayBasis" defaultValue={st.perDayBasis}>
                  <option value="CALENDAR">Calendar days in the month</option>
                  <option value="WORKING">Working days in the month</option>
                  <option value="FIXED_30">Always 30 days</option>
                </Select>
              </Field>
              <Field label="Fiscal year starts in" required hint="Used for income-tax projection and year-to-date totals">
                <Select name="fiscalYearStartMonth" defaultValue={String(st.fiscalYearStartMonth)}>{MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</Select>
              </Field>
            </FormGrid>
          ))}
          {group("Attendance deductions", "How absences and late arrivals reduce pay. Unpaid leave is always deducted.", (
            <>
              <Checkbox name="absentDeductionEnabled" defaultChecked={st.absentDeductionEnabled} label="Deduct one day of salary for each absent day" />
              <Checkbox name="lateDeductionEnabled" defaultChecked={st.lateDeductionEnabled} label="Deduct salary for repeated late arrivals" />
              <FormGrid><Field label="Late arrivals per deducted day" hint="e.g. 3 means every 3 lates in a month cost one day of salary"><Input name="latesPerDeductionDay" type="number" min={1} max={31} step={1} required defaultValue={st.latesPerDeductionDay} /></Field></FormGrid>
            </>
          ))}
          {group("Overtime", "Only overtime approved in Attendance is paid.", (
            <>
              <Checkbox name="overtimeEnabled" defaultChecked={st.overtimeEnabled} label="Pay approved overtime through payroll" />
              <FormGrid><Field label="Overtime multiplier" hint="1.5 = time and a half of the hourly rate"><Input name="overtimeMultiplier" type="number" min={0.1} max={10} step="0.05" required defaultValue={st.overtimeMultiplier} /></Field></FormGrid>
            </>
          ))}
          {group("Income tax", "Tax is projected over the fiscal year using the slabs on the Tax slabs tab.", (
            <Checkbox name="taxEnabled" defaultChecked={st.taxEnabled} label="Deduct income tax from salaries" />
          ))}
          {group("EOBI", "Fixed monthly contribution for employees marked EOBI-applicable.", (
            <>
              <Checkbox name="eobiEnabled" defaultChecked={st.eobiEnabled} label="Apply EOBI contributions" />
              <FormGrid>
                <Field label={`Employee share (${currency} / month)`}><Input name="eobiEmployeeAmount" type="number" min={0} step="0.01" defaultValue={st.eobiEmployeeAmount} /></Field>
                <Field label={`Employer share (${currency} / month)`}><Input name="eobiEmployerAmount" type="number" min={0} step="0.01" defaultValue={st.eobiEmployerAmount} /></Field>
              </FormGrid>
            </>
          ))}
          {group("Provident fund", "A percentage of basic salary for employees marked PF-applicable.", (
            <>
              <Checkbox name="pfEnabled" defaultChecked={st.pfEnabled} label="Apply provident fund contributions" />
              <FormGrid>
                <Field label="Employee contribution (% of basic)"><Input name="pfEmployeePercent" type="number" min={0} max={100} step="0.01" defaultValue={st.pfEmployeePercent} /></Field>
                <Field label="Employer contribution (% of basic)"><Input name="pfEmployerPercent" type="number" min={0} max={100} step="0.01" defaultValue={st.pfEmployerPercent} /></Field>
              </FormGrid>
            </>
          ))}
          {group("Automation", "Let NexHR prepare the draft payroll for you each month.", (
            <>
              <Checkbox name="autoPayrollDraft" defaultChecked={st.autoPayrollDraft} label="Generate the draft payroll automatically" />
              <FormGrid><Field label="Generate on day of month" hint="The draft for the current month is created on this day (or the last day of shorter months)"><Input name="autoPayrollDay" type="number" min={1} max={31} step={1} required defaultValue={st.autoPayrollDay} /></Field></FormGrid>
            </>
          ))}
        </div>
      </ActionForm>
    </Section>
  );
}
