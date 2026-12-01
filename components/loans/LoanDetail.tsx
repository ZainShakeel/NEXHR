import type { Loan, LoanRepayment } from "@prisma/client";
import { Badge, DL, Progress, StatusBadge } from "@/components/ui";
import { dayOf, fmtDate, fmtDateTime } from "@/lib/dates";
import { money, round2 } from "@/lib/format";
import { repaidPercent, upcomingSchedule, ymLabel, type YearMonth } from "@/lib/loans";

export const loanTypeLabel = (t: string) => (t === "ADVANCE" ? "Salary advance" : "Loan");

/** Read-only loan summary with repayment history and the projected deduction schedule. */
export function LoanDetail({ loan, currency, tz, now, employeeName }: {
  loan: Loan & { repayments: LoanRepayment[] }; currency: string; tz: string; now: YearMonth; employeeName?: string;
}) {
  const live = loan.status === "ACTIVE" || loan.status === "CLOSED";
  const repaid = round2(loan.repayments.reduce((a, r) => a + r.amount, 0));
  const history = [...loan.repayments].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const upcoming = upcomingSchedule(loan, loan.repayments, now);
  return (
    <div className="space-y-5">
      <DL cols={3} items={[
        ...(employeeName ? [{ label: "Employee", value: employeeName }] : []),
        { label: "Type", value: loanTypeLabel(loan.type) },
        { label: "Status", value: <StatusBadge status={loan.status} /> },
        { label: "Amount", value: money(loan.amount, currency) },
        { label: "Instalments", value: `${loan.installments} x ${money(loan.installmentAmount, currency)}` },
        { label: "Deductions start", value: ymLabel(loan.startYear, loan.startMonth) },
        { label: "Outstanding balance", value: live ? money(loan.balance, currency) : "—" },
        { label: "Repaid so far", value: live ? money(repaid, currency) : "—" },
        { label: "Requested on", value: fmtDate(dayOf(loan.createdAt, tz)) },
        { label: loan.status === "REJECTED" ? "Rejected by" : loan.status === "CANCELLED" ? "Cancelled by" : "Approved by", value: loan.decidedByName ? `${loan.decidedByName} · ${fmtDateTime(loan.decidedAt, tz)}` : "—" },
      ]} />
      {loan.reason && <div><div className="text-xs font-medium text-muted">Reason</div><p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{loan.reason}</p></div>}
      {loan.decisionNote && <div><div className="text-xs font-medium text-muted">Decision note</div><p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{loan.decisionNote}</p></div>}
      {live && (
        <div>
          <div className="mb-1 flex justify-between text-xs text-muted"><span>{repaidPercent(loan)}% repaid</span><span>{money(loan.balance, currency)} remaining</span></div>
          <Progress value={repaidPercent(loan)} />
        </div>
      )}
      {(history.length > 0 || upcoming.length > 0) && (
        <div>
          <div className="mb-2 text-[13px] font-semibold text-ink">Repayment schedule</div>
          <div className="overflow-hidden rounded-lg border border-line">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-canvas/60 text-xs uppercase tracking-wide text-muted">
                <tr><th className="px-3 py-2 font-medium">Month</th><th className="px-3 py-2 font-medium">Detail</th><th className="px-3 py-2 text-right font-medium">Amount</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {history.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 whitespace-nowrap">{ymLabel(r.year, r.month)}</td>
                    <td className="px-3 py-2">
                      <Badge tone="green">Paid</Badge>
                      <span className="ml-2 text-muted">{r.method === "PAYROLL" ? "Salary deduction" : "Manual repayment"} · {fmtDate(dayOf(r.createdAt, tz))}{r.note ? ` · ${r.note}` : ""}</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(r.amount, currency)}</td>
                  </tr>
                ))}
                {upcoming.map((u) => (
                  <tr key={`${u.year}-${u.month}`} className="text-muted">
                    <td className="px-3 py-2 whitespace-nowrap">{ymLabel(u.year, u.month)}</td>
                    <td className="px-3 py-2"><Badge tone={loan.status === "PENDING" ? "amber" : "blue"}>{loan.status === "PENDING" ? "Proposed" : "Scheduled"}</Badge></td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(u.amount, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {loan.status === "ACTIVE" && <p className="mt-1.5 text-xs text-muted">Scheduled deductions are taken automatically when each month's payroll is paid.</p>}
        </div>
      )}
    </div>
  );
}
