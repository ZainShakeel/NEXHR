import Link from "next/link";
import { FileText, Landmark, TrendingUp, Wallet } from "lucide-react";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { fmtDate, monthName, today } from "@/lib/dates";
import { money } from "@/lib/format";
import { EmptyState, LinkButton, Section, StatCard, StatusBadge, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { employeeYtd, payrollSettings } from "@/lib/payroll/queries";

/** The signed-in employee's own payslips (released runs only), YTD totals and current salary. */
export async function MyPayslipsTab({ s }: { s: Session }) {
  const employeeId = s.employeeId!;
  const cur = s.company.currency;
  const now = today(s.company.timezone);
  const settings = await payrollSettings(s.companyId);
  const [slips, structure, ytd] = await Promise.all([
    db.payslip.findMany({
      where: { companyId: s.companyId, employeeId, run: { status: { in: ["APPROVED", "PAID"] } } },
      orderBy: [{ year: "desc" }, { month: "desc" }], take: 60,
    }),
    db.salaryStructure.findFirst({
      where: { employeeId, employee: { companyId: s.companyId }, effectiveFrom: { lte: now } },
      orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
      include: { lines: { include: { component: true } } },
    }),
    employeeYtd(s.companyId, employeeId, now.getUTCFullYear(), now.getUTCMonth() + 1, settings.fiscalYearStartMonth),
  ]);
  const lines = (structure?.lines ?? []).slice().sort((a, b) => a.component.sortOrder - b.component.sortOrder);
  const earnings = lines.filter((l) => l.component.type === "EARNING");
  const deductions = lines.filter((l) => l.component.type === "DEDUCTION");

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={`Gross earnings, FY ${ytd.fiscalYear}`} value={money(ytd.gross, cur)} hint={`${ytd.months} payslip${ytd.months === 1 ? "" : "s"} this fiscal year`} icon={<TrendingUp />} />
        <StatCard label="Income tax deducted" value={money(ytd.tax, cur)} hint="Fiscal year to date" icon={<Landmark />} tone="amber" />
        <StatCard label="Net pay received" value={money(ytd.net, cur)} hint="Fiscal year to date" icon={<Wallet />} tone="green" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Section title="Payslips" description="Payslips appear here once payroll is approved" padded={false}>
          {slips.length === 0 ? (
            <EmptyState icon={<FileText />} title="No payslips yet" description="Your payslip will appear here as soon as the first payroll that includes you is approved." />
          ) : (
            <Table>
              <THead><TR><TH>Month</TH><TH className="text-right">Earnings</TH><TH className="text-right">Deductions</TH><TH className="text-right">Net pay</TH><TH>Status</TH><TH /></TR></THead>
              <TBody>
                {slips.map((p) => (
                  <TR key={p.id}>
                    <TD><Link href={`/payroll/payslips/${p.id}`} className="font-medium text-ink hover:text-brand-700">{monthName(p.month)} {p.year}</Link></TD>
                    <TD className="text-right tabular-nums">{money(p.totalEarnings, cur)}</TD>
                    <TD className="text-right tabular-nums">{money(p.totalDeductions, cur)}</TD>
                    <TD className="text-right font-semibold tabular-nums">{money(p.netPay, cur)}</TD>
                    <TD><StatusBadge status={p.isPaid ? "PAID" : "PENDING"} label={p.isPaid ? "Paid" : "Processing"} /></TD>
                    <TD className="text-right"><LinkButton href={`/payroll/payslips/${p.id}`} variant="outline" size="sm">View payslip</LinkButton></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>

        <Section title="Current salary" description={structure ? `Effective from ${fmtDate(structure.effectiveFrom)}` : undefined}>
          {!structure ? (
            <p className="text-sm text-muted">Your salary structure has not been set up yet. Please contact HR.</p>
          ) : (
            <div className="space-y-2 text-sm">
              <Row label="Basic salary" value={money(structure.basic, cur)} />
              {earnings.map((l) => <Row key={l.id} label={l.component.name} value={money(l.amount, cur)} />)}
              <div className="flex items-center justify-between border-t border-line pt-2 font-semibold"><span>Monthly gross</span><span className="tabular-nums">{money(structure.gross, cur)}</span></div>
              {deductions.length > 0 && (
                <div className="pt-2">
                  <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Recurring deductions</div>
                  {deductions.map((l) => <Row key={l.id} label={l.component.name} value={money(l.amount, cur)} />)}
                </div>
              )}
              <p className="pt-2 text-xs text-muted">Tax, EOBI and attendance-based deductions are calculated each month and shown on the payslip.</p>
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-3"><span className="text-muted">{label}</span><span className="tabular-nums text-ink">{value}</span></div>;
}
