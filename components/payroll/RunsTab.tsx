import Link from "next/link";
import { AlertTriangle, Banknote, Building2, Play, Users } from "lucide-react";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { fiscalYearOf, fmtDate, dayOf, MONTHS, monthName, today } from "@/lib/dates";
import { money, num } from "@/lib/format";
import { Button, EmptyState, Field, FormGrid, Input, LinkButton, Section, Select, StatCard, StatusBadge, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { ActionForm, Modal } from "@/components/ui/client";
import { fiscalMonthsUpTo } from "@/lib/payroll/calc";
import { payrollSettings } from "@/lib/payroll/queries";
import { runPayroll } from "@/app/(app)/payroll/actions";

/** Admin: list of payroll runs + "Run payroll". */
export async function RunsTab({ s }: { s: Session }) {
  const cur = s.company.currency;
  const now = today(s.company.timezone);
  const y = now.getUTCFullYear(), m = now.getUTCMonth() + 1;
  const settings = await payrollSettings(s.companyId);
  const [runs, missing, active] = await Promise.all([
    db.payrollRun.findMany({ where: { companyId: s.companyId }, orderBy: [{ year: "desc" }, { month: "desc" }], take: 60 }),
    db.employee.count({ where: { companyId: s.companyId, status: { in: ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] }, salaryStructures: { none: {} } } }),
    db.employee.count({ where: { companyId: s.companyId, status: { in: ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] } } }),
  ]);
  const last = runs[0];
  const fyMonths = new Set(fiscalMonthsUpTo(y, m, settings.fiscalYearStartMonth).map((p) => `${p.year}-${p.month}`));
  const fyRuns = runs.filter((r) => fyMonths.has(`${r.year}-${r.month}`));
  const ytdCost = fyRuns.reduce((a, r) => a + r.totalEmployerCost, 0);
  const hasCurrent = runs.some((r) => r.year === y && r.month === m);

  const runButton = (
    <Modal trigger={<Button><Play className="h-4 w-4" />Run payroll</Button>} title="Run payroll" description="Creates a draft for the month from attendance, leave, salaries, adjustments, loans and expense claims. You can review and recalculate it before approving.">
      <ActionForm action={runPayroll} submitLabel="Generate draft">
        <FormGrid>
          <Field label="Month" required>
            <Select name="month" defaultValue={String(m)} required>{MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</Select>
          </Field>
          <Field label="Year" required><Input name="year" type="number" min={2000} max={y} defaultValue={y} required /></Field>
        </FormGrid>
        {missing > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">{missing} active employee{missing === 1 ? " has" : "s have"} no salary structure and will be left out of the run.</p>}
        <p className="text-[13px] text-muted">If a draft already exists for the month it is recalculated. Approved and paid payrolls are never changed.</p>
      </ActionForm>
    </Modal>
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Last payroll net pay" value={last ? money(last.totalNet, cur) : "—"} hint={last ? `${monthName(last.month)} ${last.year} · ${last.status.toLowerCase()}` : "No payroll run yet"} icon={<Banknote />} href={last ? `/payroll/runs/${last.id}` : undefined} />
        <StatCard label={`Payroll cost, FY ${fiscalYearOf(y, m, settings.fiscalYearStartMonth)}`} value={money(Math.round(ytdCost), cur)} hint={`${fyRuns.length} run${fyRuns.length === 1 ? "" : "s"}, incl. employer contributions`} icon={<Building2 />} tone="blue" />
        <StatCard label="Employees on payroll" value={num(active - missing)} hint={`of ${num(active)} active employees`} icon={<Users />} tone="green" />
        <StatCard label="Without salary structure" value={num(missing)} hint={missing ? "Set their salary to include them" : "Everyone has a salary"} icon={<AlertTriangle />} tone={missing ? "amber" : "gray"} href={missing ? "/payroll?tab=salaries&missing=1" : undefined} />
      </div>

      {missing > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 shrink-0" />{missing} active employee{missing === 1 ? "" : "s"} without a salary structure will be skipped by payroll.</span>
          <Link href="/payroll?tab=salaries&missing=1" className="font-medium underline underline-offset-2">Set salaries</Link>
        </div>
      )}

      <Section title="Payroll runs" description={hasCurrent ? undefined : `No payroll has been run for ${monthName(m)} ${y} yet`} actions={runButton} padded={false}>
        {runs.length === 0 ? (
          <EmptyState icon={<Banknote />} title="No payroll runs yet" description="Run your first payroll to generate payslips for every employee with a salary structure." />
        ) : (
          <Table>
            <THead><TR><TH>Month</TH><TH>Status</TH><TH className="text-right">Employees</TH><TH className="text-right">Gross</TH><TH className="text-right">Deductions</TH><TH className="text-right">Net pay</TH><TH className="text-right">Employer cost</TH><TH>Updated</TH><TH /></TR></THead>
            <TBody>
              {runs.map((r) => (
                <TR key={r.id}>
                  <TD><Link href={`/payroll/runs/${r.id}`} className="font-medium text-ink hover:text-brand-700">{monthName(r.month)} {r.year}</Link></TD>
                  <TD><StatusBadge status={r.status} /></TD>
                  <TD className="text-right tabular-nums">{r.employeeCount}</TD>
                  <TD className="text-right tabular-nums">{money(r.totalGross, cur)}</TD>
                  <TD className="text-right tabular-nums">{money(r.totalDeductions, cur)}</TD>
                  <TD className="text-right font-semibold tabular-nums">{money(r.totalNet, cur)}</TD>
                  <TD className="text-right tabular-nums">{money(r.totalEmployerCost, cur)}</TD>
                  <TD className="whitespace-nowrap text-muted">{fmtDate(dayOf(r.paidAt ?? r.approvedAt ?? r.updatedAt, s.company.timezone))}</TD>
                  <TD className="text-right"><LinkButton href={`/payroll/runs/${r.id}`} variant="outline" size="sm">Open</LinkButton></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>
    </div>
  );
}
