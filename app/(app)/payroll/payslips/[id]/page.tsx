import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { dayOf, fmtDate, fmtDateTime, monthName, monthRange } from "@/lib/dates";
import { fullName, humanize, money, num } from "@/lib/format";
import { PageHeader, StatusBadge } from "@/components/ui";
import { PrintButton } from "@/components/ui/client";
import { amountInWords } from "@/lib/payroll/words";
import { employeeYtd, payrollSettings } from "@/lib/payroll/queries";

export const metadata = { title: "Payslip" };

export default async function PayslipPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession();
  const { id } = await params;
  const admin = isAdmin(s);
  const slip = await db.payslip.findFirst({
    where: { id, companyId: s.companyId },
    include: {
      run: true, lines: { orderBy: { sortOrder: "asc" } },
      employee: { select: { id: true, firstName: true, lastName: true, code: true, joinDate: true, cnic: true, accountTitle: true, ntn: true, eobiNumber: true } },
    },
  });
  // Employees only see their own payslip, and only once the payroll is approved.
  if (!slip) notFound();
  if (!admin && (slip.employeeId !== s.employeeId || slip.run.status === "DRAFT")) notFound();

  const [company, settings] = await Promise.all([
    db.company.findUnique({ where: { id: s.companyId }, select: { name: true, logoUrl: true, address: true, city: true, country: true, phone: true, email: true, ntn: true } }),
    payrollSettings(s.companyId),
  ]);
  const ytd = await employeeYtd(s.companyId, slip.employeeId, slip.year, slip.month, settings.fiscalYearStartMonth, { includeRunId: slip.runId });
  const cur = s.company.currency;
  const amt = (n: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  const earnings = slip.lines.filter((l) => l.type === "EARNING");
  const deductions = slip.lines.filter((l) => l.type === "DEDUCTION");
  const rows = Math.max(earnings.length, deductions.length, 1);
  const label = `${monthName(slip.month)} ${slip.year}`;
  const { start, end } = monthRange(slip.year, slip.month);
  const name = fullName(slip.employee);
  const companyAddress = [company?.address, company?.city, company?.country].filter(Boolean).join(", ");
  const back = admin ? { href: `/payroll/runs/${slip.runId}`, label: `Payroll for ${label}` } : { href: "/payroll?tab=mine", label: "My payslips" };

  const info: [string, string][] = [
    ["Employee name", name], ["Employee code", slip.employee.code],
    ["Designation", slip.designation ?? "—"], ["Department", slip.department ?? "—"],
    ["Date of joining", fmtDate(slip.employee.joinDate)], ["CNIC", slip.employee.cnic ?? "—"],
    ["Payment mode", humanize(slip.paymentMode)], ["Bank", slip.paymentMode === "BANK" ? slip.bankName ?? "—" : "—"],
    ["Account title", slip.paymentMode === "BANK" ? slip.employee.accountTitle ?? name : "—"], ["Account / IBAN", slip.paymentMode === "BANK" ? slip.accountNumber ?? "—" : "—"],
  ];
  const attendance: [string, string][] = [
    ["Days in period", num(slip.daysInPeriod, 1)], ["Paid days", num(slip.paidDays, 1)], ["Present", num(slip.presentDays, 1)], ["Absent", num(slip.absentDays, 1)],
    ["Paid leave", num(slip.paidLeaveDays, 1)], ["Unpaid leave", num(slip.unpaidLeaveDays, 1)], ["Late arrivals", String(slip.lateCount)], ["Overtime hours", num(slip.overtimeHours, 2)],
  ];

  return (
    <div className="mx-auto max-w-4xl">
      {/* The app shell scrolls inside a fixed-height container; let the page flow when printing. */}
      <style>{`@media print { html, body { height: auto !important; } .h-dvh { height: auto !important; } .overflow-hidden, .overflow-y-auto { overflow: visible !important; } @page { size: A4; margin: 12mm; } }`}</style>
      <div className="no-print">
        <PageHeader back={back} title={`Payslip: ${label}`} description={`${name} · ${slip.employee.code}`}
          actions={<><StatusBadge status={slip.run.status} label={slip.run.status === "PAID" ? "Paid" : slip.run.status === "APPROVED" ? "Approved" : "Draft"} /><PrintButton /></>} />
        {slip.run.status === "DRAFT" && <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900">This payslip belongs to a draft payroll. It is not visible to the employee and may change when the payroll is recalculated.</p>}
      </div>

      <article className="print-area rounded-xl border border-line bg-white p-6 shadow-card sm:p-9">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-ink pb-5">
          <div className="flex items-center gap-4">
            {company?.logoUrl && <img src={company.logoUrl} alt="" className="h-14 w-14 rounded-lg object-contain" />}
            <div>
              <div className="text-xl font-bold tracking-tight text-ink">{company?.name ?? s.company.name}</div>
              {companyAddress && <div className="text-[13px] text-muted">{companyAddress}</div>}
              <div className="text-[13px] text-muted">{[company?.phone, company?.email, company?.ntn ? `NTN ${company.ntn}` : null].filter(Boolean).join(" · ")}</div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">Payslip</div>
            <div className="text-lg font-semibold text-ink">Payslip for {label}</div>
            <div className="text-[13px] text-muted">Pay period {fmtDate(start)} to {fmtDate(end)}</div>
          </div>
        </header>

        {/* Employee details */}
        <section className="mt-5 grid gap-x-8 gap-y-2 text-[13px] sm:grid-cols-2">
          {info.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-dashed border-line py-1">
              <span className="text-muted">{k}</span><span className="text-right font-medium text-ink">{v}</span>
            </div>
          ))}
        </section>

        {/* Attendance */}
        <section className="mt-5">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Attendance summary</h2>
          <div className="grid grid-cols-4 overflow-hidden rounded-lg border border-line text-center sm:grid-cols-8">
            {attendance.map(([k, v]) => (
              <div key={k} className="border-b border-r border-line px-2 py-2 last:border-r-0 sm:border-b-0">
                <div className="text-[11px] leading-tight text-muted">{k}</div>
                <div className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{v}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Earnings / deductions */}
        <section className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-canvas text-left text-xs font-semibold uppercase tracking-wide text-muted">
                <th className="border border-line px-3 py-2">Earnings</th><th className="border border-line px-3 py-2 text-right">Amount ({cur})</th>
                <th className="border border-line px-3 py-2">Deductions</th><th className="border border-line px-3 py-2 text-right">Amount ({cur})</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }, (_, i) => (
                <tr key={i}>
                  <td className="border-x border-line px-3 py-1.5 text-ink">{earnings[i]?.name ?? ""}</td>
                  <td className="border-x border-line px-3 py-1.5 text-right tabular-nums">{earnings[i] ? amt(earnings[i].amount) : ""}</td>
                  <td className="border-x border-line px-3 py-1.5 text-ink">{deductions[i]?.name ?? (i === 0 ? "No deductions" : "")}</td>
                  <td className="border-x border-line px-3 py-1.5 text-right tabular-nums">{deductions[i] ? amt(deductions[i].amount) : ""}</td>
                </tr>
              ))}
              <tr className="bg-canvas font-semibold text-ink">
                <td className="border border-line px-3 py-2">Total earnings</td><td className="border border-line px-3 py-2 text-right tabular-nums">{amt(slip.totalEarnings)}</td>
                <td className="border border-line px-3 py-2">Total deductions</td><td className="border border-line px-3 py-2 text-right tabular-nums">{amt(slip.totalDeductions)}</td>
              </tr>
            </tbody>
          </table>
        </section>

        {/* Net pay */}
        <section className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-brand-50 px-5 py-4" style={{ printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}>
          <div className="min-w-0">
            <div className="text-xs font-semibold uppercase tracking-wide text-brand-800">Net pay</div>
            <div className="mt-1 text-[13px] italic text-brand-900">{amountInWords(slip.netPay, cur)}</div>
          </div>
          <div className="text-3xl font-bold tabular-nums tracking-tight text-brand-800">{cur} {amt(slip.netPay)}</div>
        </section>
        {slip.note && <p className="mt-2 text-xs text-muted">Note: {slip.note}</p>}

        {/* YTD + employer contributions */}
        <section className="mt-5 grid gap-5 sm:grid-cols-2">
          <div>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Fiscal year to date (FY {ytd.fiscalYear})</h2>
            <dl className="rounded-lg border border-line text-[13px]">
              <Line label="Gross earnings" value={money(ytd.gross, cur)} />
              <Line label="Income tax deducted" value={money(ytd.tax, cur)} />
              <Line label="Net pay" value={money(ytd.net, cur)} last />
            </dl>
          </div>
          <div>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Employer contributions (not deducted from pay)</h2>
            <dl className="rounded-lg border border-line text-[13px]">
              <Line label="EOBI (employer share)" value={money(slip.eobiEmployer, cur)} />
              <Line label="Provident fund (employer share)" value={money(slip.pfEmployer, cur)} />
              <Line label="Contracted monthly gross" value={money(slip.grossSalary, cur)} last />
            </dl>
          </div>
        </section>

        <footer className="mt-8 border-t border-line pt-4 text-center text-[11px] leading-relaxed text-muted">
          This is a system generated payslip and does not require a signature or stamp.
          <br />
          {slip.run.status === "PAID" && slip.run.paidAt ? `Salary paid on ${fmtDate(dayOf(slip.run.paidAt, s.company.timezone))} · ` : ""}
          Generated by NexHR on {fmtDateTime(slip.createdAt, s.company.timezone)}
          {slip.employee.ntn ? ` · Employee NTN ${slip.employee.ntn}` : ""}{slip.employee.eobiNumber ? ` · EOBI no. ${slip.employee.eobiNumber}` : ""}
        </footer>
      </article>
    </div>
  );
}

function Line({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-4 px-3 py-2 ${last ? "" : "border-b border-line"}`}>
      <dt className="text-muted">{label}</dt><dd className="font-medium tabular-nums text-ink">{value}</dd>
    </div>
  );
}
