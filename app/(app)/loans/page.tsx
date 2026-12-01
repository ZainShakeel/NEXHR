import { Banknote, CalendarClock, HandCoins, Hourglass, Wallet } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession, type Session } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { dayOf, fmtDate } from "@/lib/dates";
import { fullName, money, round2 } from "@/lib/format";
import { LOAN_STATUSES, ON_PAYROLL, currentYm, loanFilter, monthOptions, repaidPercent, ym, ymLabel, type MonthOption, type YearMonth } from "@/lib/loans";
import {
  Button, EmptyState, Field, FilterBar, Input, PageHeader, Person, Progress, Section, Select, StatCard, StatusBadge,
  TBody, TD, TH, THead, TR, Table, Tabs, Textarea, buttonClass,
} from "@/components/ui";
import { ActionButton, ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { LoanDetail, loanTypeLabel } from "@/components/loans/LoanDetail";
import { LoanFields } from "@/components/loans/LoanFields";
import { Pager, paging } from "@/components/loans/Pager";
import { approveLoan, cancelLoan, createLoan, recordRepayment, rejectLoan, requestLoan } from "./actions";

export const metadata = { title: "Loans & Advances" };

type SP = Record<string, string | undefined>;
type Ctx = { s: Session; sp: SP; now: YearMonth; cur: string; tz: string };

export default async function LoansPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const pendingCount = admin ? await db.loan.count({ where: { companyId: s.companyId, status: "PENDING" } }) : 0;
  const tabs = [
    ...(s.employeeId ? [{ key: "mine", label: "My loans" }] : []),
    ...(admin ? [{ key: "requests", label: "Requests", count: pendingCount }, { key: "all", label: "All loans" }] : []),
  ];
  const description = "Salary loans and advances, repaid through monthly payroll deductions.";
  if (tabs.length === 0) {
    return (
      <>
        <PageHeader title="Loans & Advances" description={description} />
        <Section><EmptyState icon={<HandCoins />} title="No employee profile" description="Your account is not linked to an employee profile, so there are no loans to show." /></Section>
      </>
    );
  }
  const tab = tabs.some((t) => t.key === sp.tab) ? sp.tab! : tabs[0].key;
  const tz = s.company.timezone, cur = s.company.currency;
  const now = currentYm(tz);
  const ctx: Ctx = { s, sp, now, cur, tz };
  const months = monthOptions(now, 13);

  const employees = admin && tab !== "mine"
    ? await db.employee.findMany({ where: { companyId: s.companyId, status: { in: [...ON_PAYROLL] } }, select: { id: true, firstName: true, lastName: true, code: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }] })
    : [];
  const exportQuery = new URLSearchParams(Object.entries({ q: sp.q, status: sp.status, type: sp.type }).filter((e): e is [string, string] => !!e[1])).toString();

  return (
    <>
      <PageHeader title="Loans & Advances" description={description} actions={
        tab === "mine" ? (
          <Modal trigger={<Button>Request loan / advance</Button>} title="Request a loan or advance" description="Your request goes to HR for approval.">
            <ActionForm action={requestLoan} submitLabel="Submit request">
              <LoanFields currency={cur} months={months} />
              <Field label="Reason" required><Textarea name="reason" required maxLength={1000} placeholder="What do you need it for?" /></Field>
            </ActionForm>
          </Modal>
        ) : (
          <>
            {tab === "all" && <a href={`/loans/export${exportQuery ? `?${exportQuery}` : ""}`} download className={buttonClass("outline")}>Export CSV</a>}
            <Modal trigger={<Button>Create loan</Button>} title="Create loan" description="The loan becomes active immediately, without an approval step.">
              {employees.length === 0 ? <EmptyState title="No active employees" description="Add an employee before creating a loan." /> : (
                <ActionForm action={createLoan} submitLabel="Create loan">
                  <Field label="Employee" required>
                    <Select name="employeeId" required defaultValue="">
                      <option value="" disabled>Select employee…</option>
                      {employees.map((e) => <option key={e.id} value={e.id}>{fullName(e)} ({e.code})</option>)}
                    </Select>
                  </Field>
                  <LoanFields currency={cur} months={months} />
                  <Field label="Reason / note"><Textarea name="reason" maxLength={1000} /></Field>
                </ActionForm>
              )}
            </Modal>
          </>
        )
      } />
      <Tabs base="/loans" active={tab} tabs={tabs} />
      {tab === "mine" && <MyLoans {...ctx} />}
      {tab === "requests" && <Requests {...ctx} />}
      {tab === "all" && <AllLoans {...ctx} months={months} />}
    </>
  );
}

function BalanceCell({ loan, cur }: { loan: { status: string; amount: number; balance: number }; cur: string }) {
  if (loan.status !== "ACTIVE" && loan.status !== "CLOSED") return <span className="text-muted">—</span>;
  return (
    <div className="min-w-[130px]">
      <div className="mb-1 flex justify-between gap-3 text-[13px]"><span className="tabular-nums">{money(loan.balance, cur)}</span><span className="text-xs text-muted">{repaidPercent(loan)}%</span></div>
      <Progress value={repaidPercent(loan)} />
    </div>
  );
}

// ── My loans ──
async function MyLoans({ s, now, cur, tz }: Ctx) {
  const loans = await db.loan.findMany({ where: { companyId: s.companyId, employeeId: s.employeeId! }, include: { repayments: true }, orderBy: { createdAt: "desc" } });
  const active = loans.filter((l) => l.status === "ACTIVE");
  const outstanding = round2(active.reduce((a, l) => a + l.balance, 0));
  const monthly = round2(active.reduce((a, l) => a + Math.min(l.installmentAmount, l.balance), 0));
  const repaid = round2(loans.reduce((a, l) => a + l.repayments.reduce((b, r) => b + r.amount, 0), 0));
  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <StatCard label="Outstanding balance" value={money(outstanding, cur)} hint={`${active.length} active`} icon={<Wallet />} tone="amber" />
        <StatCard label="Monthly deduction" value={money(monthly, cur)} hint="From your salary" icon={<CalendarClock />} tone="blue" />
        <StatCard label="Repaid to date" value={money(repaid, cur)} icon={<Banknote />} tone="green" />
      </div>
      <Section padded={false}>
        {loans.length === 0 ? (
          <EmptyState icon={<HandCoins />} title="No loans or advances yet" description="Use “Request loan / advance” to ask for one. Approved amounts are repaid through monthly salary deductions." />
        ) : (
          <Table>
            <THead><TR><TH>Type</TH><TH>Requested</TH><TH className="text-right">Amount</TH><TH>Instalment</TH><TH>Starts</TH><TH>Balance</TH><TH>Status</TH><TH /></TR></THead>
            <TBody>
              {loans.map((l) => (
                <TR key={l.id}>
                  <TD className="font-medium text-ink">{loanTypeLabel(l.type)}</TD>
                  <TD className="whitespace-nowrap text-muted">{fmtDate(dayOf(l.createdAt, tz))}</TD>
                  <TD className="text-right whitespace-nowrap tabular-nums">{money(l.amount, cur)}</TD>
                  <TD className="whitespace-nowrap">{l.installments} x {money(l.installmentAmount, cur)}</TD>
                  <TD className="whitespace-nowrap">{ymLabel(l.startYear, l.startMonth)}</TD>
                  <TD><BalanceCell loan={l} cur={cur} /></TD>
                  <TD><StatusBadge status={l.status} /></TD>
                  <TD>
                    <div className="flex justify-end gap-2">
                      <Modal trigger={<Button variant="outline" size="sm">Details</Button>} title={loanTypeLabel(l.type)} size="lg">
                        <LoanDetail loan={l} currency={cur} tz={tz} now={now} />
                      </Modal>
                      {l.status === "PENDING" && <ActionButton action={cancelLoan.bind(null, l.id)} confirm="Withdraw this request?" variant="ghost">Withdraw</ActionButton>}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>
    </>
  );
}

// ── Requests (admin) ──
async function Requests({ s, now, cur, tz }: Ctx) {
  const loans = await db.loan.findMany({
    where: { companyId: s.companyId, status: "PENDING" },
    include: { repayments: true, employee: { select: { id: true, firstName: true, lastName: true, code: true, designation: { select: { title: true } } } } },
    orderBy: { createdAt: "asc" },
  });
  const empIds = [...new Set(loans.map((l) => l.employeeId))];
  const [structures, balances] = empIds.length ? await Promise.all([
    db.salaryStructure.findMany({ where: { employeeId: { in: empIds }, isCurrent: true, employee: { companyId: s.companyId } }, select: { employeeId: true, gross: true }, orderBy: { effectiveFrom: "asc" } }),
    db.loan.groupBy({ by: ["employeeId"], where: { companyId: s.companyId, status: "ACTIVE", employeeId: { in: empIds } }, _sum: { balance: true } }),
  ]) : [[], []];
  const grossOf = new Map(structures.map((x) => [x.employeeId, x.gross]));
  const owedOf = new Map(balances.map((b) => [b.employeeId, round2(b._sum.balance ?? 0)]));
  return (
    <Section padded={false}>
      {loans.length === 0 ? (
        <EmptyState icon={<Hourglass />} title="No pending requests" description="New loan and advance requests from employees will appear here for approval." />
      ) : (
        <Table>
          <THead><TR><TH>Employee</TH><TH>Request</TH><TH>Instalment</TH><TH>Starts</TH><TH className="text-right">Monthly gross</TH><TH className="text-right">Already owed</TH><TH>Requested</TH><TH /></TR></THead>
          <TBody>
            {loans.map((l) => {
              const name = fullName(l.employee);
              const gross = grossOf.get(l.employeeId);
              const owed = owedOf.get(l.employeeId) ?? 0;
              const share = gross && gross > 0 ? Math.round((l.installmentAmount / gross) * 100) : null;
              const months = monthOptions(now, 13, { year: l.startYear, month: l.startMonth });
              return (
                <TR key={l.id}>
                  <TD><Person name={name} sub={`${l.employee.code}${l.employee.designation ? ` · ${l.employee.designation.title}` : ""}`} href={`/people/${l.employee.id}`} /></TD>
                  <TD>
                    <div className="font-medium whitespace-nowrap text-ink">{money(l.amount, cur)} <span className="font-normal text-muted">· {loanTypeLabel(l.type)}</span></div>
                    {l.reason && <div className="max-w-[260px] truncate text-xs text-muted" title={l.reason}>{l.reason}</div>}
                  </TD>
                  <TD className="whitespace-nowrap">
                    {l.installments} x {money(l.installmentAmount, cur)}
                    {share !== null && <div className={`text-xs ${share > 50 ? "text-red-600" : "text-muted"}`}>{share}% of gross</div>}
                  </TD>
                  <TD className="whitespace-nowrap">{ymLabel(l.startYear, l.startMonth)}</TD>
                  <TD className="text-right whitespace-nowrap tabular-nums">{gross != null ? money(gross, cur) : <span className="text-muted">Not set</span>}</TD>
                  <TD className={`text-right whitespace-nowrap tabular-nums ${owed > 0 ? "text-amber-700" : "text-muted"}`}>{owed > 0 ? money(owed, cur) : "None"}</TD>
                  <TD className="whitespace-nowrap text-muted">{fmtDate(dayOf(l.createdAt, tz))}</TD>
                  <TD>
                    <div className="flex justify-end gap-2">
                      <Modal trigger={<Button size="sm">Review</Button>} title={`Approve request - ${name}`} description="Adjust the terms if needed, then approve." size="lg">
                        <div className="space-y-5">
                          <div className="grid gap-3 rounded-lg border border-line bg-canvas/60 p-3 text-[13px] sm:grid-cols-3">
                            <div><div className="text-xs text-muted">Monthly gross</div><div className="font-medium text-ink">{gross != null ? money(gross, cur) : "Not set"}</div></div>
                            <div><div className="text-xs text-muted">Already owed</div><div className="font-medium text-ink">{owed > 0 ? money(owed, cur) : "None"}</div></div>
                            <div><div className="text-xs text-muted">Requested</div><div className="font-medium text-ink">{money(l.amount, cur)} · {l.installments} instalment{l.installments === 1 ? "" : "s"}</div></div>
                          </div>
                          {l.reason && <div><div className="text-xs font-medium text-muted">Reason</div><p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{l.reason}</p></div>}
                          <ActionForm action={approveLoan} submitLabel="Approve">
                            <input type="hidden" name="id" value={l.id} />
                            <LoanFields currency={cur} months={months} lockType defaults={{ type: l.type, amount: l.amount, installments: l.installments, start: ym(l.startYear, l.startMonth) }} />
                            <Field label="Note for the employee"><Textarea name="note" rows={2} maxLength={500} /></Field>
                          </ActionForm>
                        </div>
                      </Modal>
                      <Modal trigger={<Button variant="outline" size="sm">Reject</Button>} title={`Reject request - ${name}`} size="sm">
                        <ActionForm action={rejectLoan} submitLabel="Reject request" submitVariant="danger">
                          <input type="hidden" name="id" value={l.id} />
                          <Field label="Note for the employee" required><Textarea name="note" required maxLength={500} placeholder="Why is the request being rejected?" /></Field>
                        </ActionForm>
                      </Modal>
                    </div>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </Section>
  );
}

// ── All loans (admin) ──
async function AllLoans({ s, sp, now, cur, tz }: Ctx & { months: MonthOption[] }) {
  const where = loanFilter(s.companyId, sp);
  const yearStart = new Date(Date.UTC(now.year, 0, 1) - 14 * 3600_000), yearEnd = new Date(Date.UTC(now.year + 1, 0, 1) + 12 * 3600_000);
  const [total, outstanding, decidedThisYear] = await Promise.all([
    db.loan.count({ where }),
    db.loan.aggregate({ where: { companyId: s.companyId, status: "ACTIVE" }, _sum: { balance: true }, _count: true }),
    db.loan.findMany({ where: { companyId: s.companyId, status: { in: ["ACTIVE", "CLOSED"] }, decidedAt: { gte: yearStart, lt: yearEnd } }, select: { amount: true, decidedAt: true } }),
  ]);
  const disbursed = decidedThisYear.filter((l) => l.decidedAt && dayOf(l.decidedAt, tz).getUTCFullYear() === now.year);
  const { page, pages, skip, take } = paging(sp.page, total);
  const loans = await db.loan.findMany({
    where, skip, take, orderBy: { createdAt: "desc" },
    include: { repayments: true, employee: { select: { id: true, firstName: true, lastName: true, code: true } } },
  });
  const filtered = !!(sp.q || sp.status || sp.type);
  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <StatCard label="Outstanding balance" value={money(round2(outstanding._sum.balance ?? 0), cur)} hint="Across all active loans" icon={<Wallet />} tone="amber" />
        <StatCard label="Active loans" value={outstanding._count} icon={<HandCoins />} />
        <StatCard label={`Disbursed in ${now.year}`} value={money(round2(disbursed.reduce((a, l) => a + l.amount, 0)), cur)} hint={`${disbursed.length} loan${disbursed.length === 1 ? "" : "s"} approved`} icon={<Banknote />} tone="blue" />
      </div>
      <FilterBar action="/loans">
        <input type="hidden" name="tab" value="all" />
        <Input name="q" defaultValue={sp.q ?? ""} placeholder="Search employee name or code" className="w-full sm:w-64" />
        <AutoSubmitSelect name="status" defaultValue={sp.status ?? ""}>
          <option value="">All statuses</option>
          {LOAN_STATUSES.map((x) => <option key={x} value={x}>{x.charAt(0) + x.slice(1).toLowerCase()}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="type" defaultValue={sp.type ?? ""}>
          <option value="">All types</option>
          <option value="LOAN">Loans</option>
          <option value="ADVANCE">Advances</option>
        </AutoSubmitSelect>
        <Button type="submit" variant="outline">Search</Button>
      </FilterBar>
      <Section padded={false}>
        {loans.length === 0 ? (
          <EmptyState icon={<HandCoins />} title={filtered ? "No loans match these filters" : "No loans yet"} description={filtered ? "Try a different search or clear the filters." : "Approved requests and loans you create will be listed here."} />
        ) : (
          <>
            <Table>
              <THead><TR><TH>Employee</TH><TH>Type</TH><TH className="text-right">Amount</TH><TH>Instalment</TH><TH>Starts</TH><TH>Balance</TH><TH>Status</TH><TH /></TR></THead>
              <TBody>
                {loans.map((l) => {
                  const name = fullName(l.employee);
                  const cancellable = (l.status === "PENDING" || l.status === "ACTIVE") && l.repayments.length === 0;
                  return (
                    <TR key={l.id}>
                      <TD><Person name={name} sub={l.employee.code} href={`/people/${l.employee.id}`} /></TD>
                      <TD className="whitespace-nowrap">{loanTypeLabel(l.type)}</TD>
                      <TD className="text-right whitespace-nowrap tabular-nums">{money(l.amount, cur)}</TD>
                      <TD className="whitespace-nowrap">{l.installments} x {money(l.installmentAmount, cur)}</TD>
                      <TD className="whitespace-nowrap">{ymLabel(l.startYear, l.startMonth)}</TD>
                      <TD><BalanceCell loan={l} cur={cur} /></TD>
                      <TD><StatusBadge status={l.status} /></TD>
                      <TD>
                        <div className="flex justify-end gap-2">
                          {l.status === "ACTIVE" && (
                            <Modal trigger={<Button variant="outline" size="sm">Repayment</Button>} title="Record manual repayment" description={`${name} · ${money(l.balance, cur)} outstanding`} size="sm">
                              <ActionForm action={recordRepayment} submitLabel="Record repayment">
                                <input type="hidden" name="id" value={l.id} />
                                <Field label={`Amount (${cur})`} required hint={`Up to ${money(l.balance, cur)}. Paying the full balance closes the loan.`}>
                                  <Input name="amount" type="number" min="0.01" max={l.balance} step="0.01" required defaultValue={Math.min(l.installmentAmount, l.balance)} />
                                </Field>
                                <Field label="Note"><Input name="note" maxLength={200} placeholder="e.g. Cash received, bank transfer ref" /></Field>
                              </ActionForm>
                            </Modal>
                          )}
                          <Modal trigger={<Button variant="outline" size="sm">Details</Button>} title={`${loanTypeLabel(l.type)} - ${name}`} size="lg">
                            <LoanDetail loan={l} currency={cur} tz={tz} now={now} employeeName={`${name} (${l.employee.code})`} />
                            {cancellable && (
                              <div className="mt-5 flex items-center justify-between gap-3 border-t border-line pt-4">
                                <span className="text-[13px] text-muted">No repayments have been made, so this loan can still be cancelled.</span>
                                <ActionButton action={cancelLoan.bind(null, l.id)} confirm={`Cancel this ${loanTypeLabel(l.type).toLowerCase()} for ${name}?`} variant="danger">Cancel loan</ActionButton>
                              </div>
                            )}
                          </Modal>
                        </div>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pager base="/loans" params={{ ...sp, tab: "all" }} page={page} pages={pages} total={total} />
          </>
        )}
      </Section>
    </>
  );
}
