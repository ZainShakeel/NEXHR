import Link from "next/link";
import { CheckCircle2, ClipboardCheck, Hourglass, Paperclip, Receipt, Tags, Wallet } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession, type Session } from "@/lib/session";
import { getTeamIds, isAdmin } from "@/lib/permissions";
import { dayOf, fmtDate, fmtDateTime, today, ymd } from "@/lib/dates";
import { fileUrl } from "@/lib/files";
import { fullName, humanize, money, round2 } from "@/lib/format";
import { currentYm, monthOptions } from "@/lib/loans";
import { EXPENSE_STATUSES, claimFilter, payoutState } from "@/lib/expenses";
import {
  Badge, Button, Checkbox, EmptyState, Field, FilterBar, FormGrid, Input, PageHeader, Person, Section, Select, StatCard, StatusBadge,
  TBody, TD, TH, THead, TR, Table, Tabs, Textarea, buttonClass,
} from "@/components/ui";
import { ActionButton, ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { Pager, paging } from "@/components/loans/Pager";
import { approveClaim, cancelClaim, deleteCategory, markReimbursed, rejectClaim, saveCategory, submitClaim } from "./actions";

export const metadata = { title: "Expenses" };

type SP = Record<string, string | undefined>;
type Ctx = { s: Session; sp: SP; cur: string; tz: string };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const teamIds = admin ? [] : await getTeamIds(s);
  const approver = admin || teamIds.length > 0;
  const approvalWhere = { companyId: s.companyId, status: "PENDING" as const, ...(admin ? {} : { employeeId: { in: teamIds } }) };
  const pendingCount = approver ? await db.expenseClaim.count({ where: approvalWhere }) : 0;
  const tabs = [
    ...(s.employeeId ? [{ key: "mine", label: "My claims" }] : []),
    ...(approver ? [{ key: "approvals", label: "Approvals", count: pendingCount }] : []),
    ...(admin ? [{ key: "all", label: "All claims" }, { key: "categories", label: "Categories" }] : []),
  ];
  const description = "Claim business expenses and track their approval and reimbursement.";
  if (tabs.length === 0) {
    return (
      <>
        <PageHeader title="Expenses" description={description} />
        <Section><EmptyState icon={<Receipt />} title="No employee profile" description="Your account is not linked to an employee profile, so there are no claims to show." /></Section>
      </>
    );
  }
  const tab = tabs.some((t) => t.key === sp.tab) ? sp.tab! : tabs[0].key;
  const tz = s.company.timezone, cur = s.company.currency;
  const ctx: Ctx = { s, sp, cur, tz };
  const categories = tab === "mine" || tab === "all"
    ? await db.expenseCategory.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" } })
    : [];
  const activeCategories = categories.filter((c) => c.isActive);
  const exportQuery = new URLSearchParams(Object.entries({ q: sp.q, status: sp.status, category: sp.category, month: sp.month }).filter((e): e is [string, string] => !!e[1])).toString();

  return (
    <>
      <PageHeader title="Expenses" description={description} actions={
        tab === "mine" ? (
          <Modal trigger={<Button>New claim</Button>} title="New expense claim" description="Attach the receipt so your claim can be approved quickly." size="lg">
            {activeCategories.length === 0 ? (
              <EmptyState icon={<Tags />} title="No expense categories yet" description={admin ? "Add at least one category in the Categories tab before submitting claims." : "HR has not set up any expense categories yet. Please check back later."}
                action={admin ? <Link href="/expenses?tab=categories" className={buttonClass("outline")}>Manage categories</Link> : undefined} />
            ) : (
              <ActionForm action={submitClaim} submitLabel="Submit claim">
                <FormGrid>
                  <Field label="Category" required>
                    <Select name="categoryId" required defaultValue="">
                      <option value="" disabled>Select category…</option>
                      {activeCategories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.maxAmount != null ? ` (max ${money(c.maxAmount, cur)})` : ""}</option>)}
                    </Select>
                  </Field>
                  <Field label="Expense date" required><Input name="expenseDate" type="date" required max={ymd(today(tz))} defaultValue={ymd(today(tz))} /></Field>
                  <Field label="Title" required><Input name="title" required maxLength={120} placeholder="e.g. Taxi to client meeting" /></Field>
                  <Field label={`Amount (${cur})`} required><Input name="amount" type="number" min="0.01" step="0.01" inputMode="decimal" required /></Field>
                </FormGrid>
                <Field label="Description"><Textarea name="description" maxLength={1000} placeholder="Anything the approver should know" /></Field>
                <Field label="Receipt" hint="Image or PDF, up to 5 MB"><Input name="file" type="file" accept="image/*,application/pdf" /></Field>
                <Checkbox name="viaPayroll" defaultChecked label="Reimburse with my next salary" />
              </ActionForm>
            )}
          </Modal>
        ) : tab === "all" ? (
          <a href={`/expenses/export${exportQuery ? `?${exportQuery}` : ""}`} download className={buttonClass("outline")}>Export CSV</a>
        ) : tab === "categories" ? (
          <Modal trigger={<Button>Add category</Button>} title="Add expense category"><CategoryForm cur={cur} /></Modal>
        ) : undefined
      } />
      <Tabs base="/expenses" active={tab} tabs={tabs} />
      {tab === "mine" && <MyClaims {...ctx} />}
      {tab === "approvals" && <Approvals {...ctx} where={approvalWhere} admin={admin} />}
      {tab === "all" && <AllClaims {...ctx} categories={categories} />}
      {tab === "categories" && <Categories {...ctx} />}
    </>
  );
}

function ClaimTitle({ c }: { c: { title: string; description: string | null; fileId: string | null } }) {
  const url = fileUrl(c.fileId);
  return (
    <div className="min-w-[180px] max-w-[320px]">
      <div className="font-medium text-ink">{c.title}</div>
      {c.description && <div className="truncate text-xs text-muted" title={c.description}>{c.description}</div>}
      {url && <a href={url} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline"><Paperclip className="h-3 w-3" />View receipt</a>}
    </div>
  );
}

function Payout({ c }: { c: { status: string; viaPayroll: boolean; payslipId: string | null } }) {
  const p = payoutState(c);
  if (!p) return null;
  const badge = <Badge tone={p.tone}>{p.label}</Badge>;
  return <div className="mt-1">{p.payslipId ? <Link href={`/payroll/payslips/${p.payslipId}`} title="Open payslip" className="hover:opacity-80">{badge}</Link> : badge}</div>;
}

function CategoryForm({ cur, category }: { cur: string; category?: { id: string; name: string; maxAmount: number | null; isActive: boolean } }) {
  return (
    <ActionForm action={saveCategory}>
      {category && <input type="hidden" name="id" value={category.id} />}
      <Field label="Name" required><Input name="name" required maxLength={60} defaultValue={category?.name} placeholder="e.g. Travel" /></Field>
      <Field label={`Maximum per claim (${cur})`} hint="Leave empty for no limit"><Input name="maxAmount" type="number" min="0.01" step="0.01" defaultValue={category?.maxAmount ?? ""} /></Field>
      <Checkbox name="isActive" defaultChecked={category ? category.isActive : true} label="Active - employees can pick this category" />
    </ActionForm>
  );
}

// ── My claims ──
async function MyClaims({ s, cur, tz }: Ctx) {
  const claims = await db.expenseClaim.findMany({ where: { companyId: s.companyId, employeeId: s.employeeId! }, include: { category: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 200 });
  const sum = (st: string[]) => round2(claims.filter((c) => st.includes(c.status)).reduce((a, c) => a + c.amount, 0));
  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <StatCard label="Awaiting approval" value={money(sum(["PENDING"]), cur)} hint={`${claims.filter((c) => c.status === "PENDING").length} pending`} icon={<Hourglass />} tone="amber" />
        <StatCard label="Approved, to be paid" value={money(sum(["APPROVED"]), cur)} icon={<Wallet />} tone="blue" />
        <StatCard label="Reimbursed" value={money(sum(["REIMBURSED"]), cur)} icon={<CheckCircle2 />} tone="green" />
      </div>
      <Section padded={false}>
        {claims.length === 0 ? (
          <EmptyState icon={<Receipt />} title="No expense claims yet" description="Use “New claim” to submit a business expense with its receipt." />
        ) : (
          <Table>
            <THead><TR><TH>Claim</TH><TH>Category</TH><TH>Expense date</TH><TH className="text-right">Amount</TH><TH>Status</TH><TH>Decision</TH><TH /></TR></THead>
            <TBody>
              {claims.map((c) => (
                <TR key={c.id}>
                  <TD><ClaimTitle c={c} /></TD>
                  <TD className="whitespace-nowrap">{c.category.name}</TD>
                  <TD className="whitespace-nowrap">{fmtDate(c.expenseDate)}</TD>
                  <TD className="text-right whitespace-nowrap tabular-nums">{money(c.amount, cur)}</TD>
                  <TD><StatusBadge status={c.status} /><Payout c={c} /></TD>
                  <TD className="text-[13px] text-muted">
                    {c.decidedByName ? <div className="whitespace-nowrap">{c.decidedByName} · {fmtDate(dayOf(c.decidedAt!, tz))}</div> : c.status === "PENDING" ? (c.viaPayroll ? "Pay with salary" : "Pay directly") : "—"}
                    {c.decisionNote && <div className="max-w-[240px] text-xs" title={c.decisionNote}>{c.decisionNote}</div>}
                    {c.reimbursedAt && <div className="text-xs whitespace-nowrap">Reimbursed {fmtDate(dayOf(c.reimbursedAt, tz))}</div>}
                  </TD>
                  <TD className="text-right">{c.status === "PENDING" && <ActionButton action={cancelClaim.bind(null, c.id)} confirm="Cancel this claim?" variant="ghost">Cancel</ActionButton>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>
    </>
  );
}

// ── Approvals (managers: reporting line, admins: everyone) ──
async function Approvals({ s, cur, tz, where, admin }: Ctx & { where: { companyId: string; status: "PENDING"; employeeId?: { in: string[] } }; admin: boolean }) {
  const claims = await db.expenseClaim.findMany({
    where, orderBy: { createdAt: "asc" }, take: 200,
    include: { category: { select: { name: true, maxAmount: true } }, employee: { select: { id: true, firstName: true, lastName: true, code: true } } },
  });
  return (
    <Section padded={false}>
      {claims.length === 0 ? (
        <EmptyState icon={<ClipboardCheck />} title="Nothing to approve" description={admin ? "Pending expense claims from employees will appear here." : "Pending expense claims from your team will appear here."} />
      ) : (
        <Table>
          <THead><TR><TH>Employee</TH><TH>Claim</TH><TH>Category</TH><TH>Expense date</TH><TH className="text-right">Amount</TH><TH>Payout</TH><TH>Submitted</TH><TH /></TR></THead>
          <TBody>
            {claims.map((c) => {
              const name = fullName(c.employee);
              const own = c.employeeId === s.employeeId;
              return (
                <TR key={c.id}>
                  <TD><Person name={name} sub={c.employee.code} href={`/people/${c.employee.id}`} /></TD>
                  <TD><ClaimTitle c={c} />{!c.fileId && <div className="mt-0.5 text-xs text-amber-700">No receipt attached</div>}</TD>
                  <TD className="whitespace-nowrap">{c.category.name}</TD>
                  <TD className="whitespace-nowrap">{fmtDate(c.expenseDate)}</TD>
                  <TD className="text-right whitespace-nowrap tabular-nums">{money(c.amount, cur)}</TD>
                  <TD className="whitespace-nowrap text-[13px] text-muted">{c.viaPayroll ? "With salary" : "Paid directly"}</TD>
                  <TD className="whitespace-nowrap text-muted">{fmtDate(dayOf(c.createdAt, tz))}</TD>
                  <TD>
                    <div className="flex justify-end gap-2">
                      <ActionButton action={approveClaim.bind(null, c.id)} variant="primary" confirm={`Approve ${money(c.amount, cur)} for ${own ? "your own claim" : name}?`}>Approve</ActionButton>
                      <Modal trigger={<Button variant="outline" size="sm">Reject</Button>} title={`Reject claim - ${name}`} description={`${c.title} · ${money(c.amount, cur)}`} size="sm">
                        <ActionForm action={rejectClaim} submitLabel="Reject claim" submitVariant="danger">
                          <input type="hidden" name="id" value={c.id} />
                          <Field label="Note for the employee" required><Textarea name="note" required maxLength={500} placeholder="Why is the claim being rejected?" /></Field>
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

// ── All claims (admin) ──
async function AllClaims({ s, sp, cur, tz, categories }: Ctx & { categories: { id: string; name: string }[] }) {
  const where = claimFilter(s.companyId, sp);
  const [total, byStatus] = await Promise.all([
    db.expenseClaim.count({ where }),
    db.expenseClaim.groupBy({ by: ["status"], where: claimFilter(s.companyId, sp, false), _sum: { amount: true }, _count: { _all: true } }),
  ]);
  const { page, pages, skip, take } = paging(sp.page, total);
  const claims = await db.expenseClaim.findMany({
    where, skip, take, orderBy: { createdAt: "desc" },
    include: { category: { select: { name: true } }, employee: { select: { id: true, firstName: true, lastName: true, code: true } } },
  });
  const stat = (st: string) => { const g = byStatus.find((b) => b.status === st); return { sum: round2(g?._sum.amount ?? 0), count: g?._count._all ?? 0 }; };
  const filtered = !!(sp.q || sp.status || sp.category || sp.month);
  const tones = { PENDING: "amber", APPROVED: "blue", REIMBURSED: "green", REJECTED: "red" } as const;
  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(["PENDING", "APPROVED", "REIMBURSED", "REJECTED"] as const).map((st) => (
          <StatCard key={st} label={st === "APPROVED" ? "Approved, unpaid" : humanize(st)} value={money(stat(st).sum, cur)} hint={`${stat(st).count} claim${stat(st).count === 1 ? "" : "s"}`} tone={tones[st]} icon={<Receipt />} />
        ))}
      </div>
      <FilterBar action="/expenses">
        <input type="hidden" name="tab" value="all" />
        <Input name="q" defaultValue={sp.q ?? ""} placeholder="Search employee name or code" className="w-full sm:w-64" />
        <AutoSubmitSelect name="status" defaultValue={sp.status ?? ""}>
          <option value="">All statuses</option>
          {EXPENSE_STATUSES.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="category" defaultValue={sp.category ?? ""}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="month" defaultValue={sp.month ?? ""}>
          <option value="">Any month</option>
          {monthOptions(currentYm(tz), -24).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </AutoSubmitSelect>
        <Button type="submit" variant="outline">Search</Button>
      </FilterBar>
      <Section padded={false}>
        {claims.length === 0 ? (
          <EmptyState icon={<Receipt />} title={filtered ? "No claims match these filters" : "No expense claims yet"} description={filtered ? "Try a different search or clear the filters." : "Claims submitted by employees will be listed here."} />
        ) : (
          <>
            <Table>
              <THead><TR><TH>Employee</TH><TH>Claim</TH><TH>Category</TH><TH>Expense date</TH><TH className="text-right">Amount</TH><TH>Status</TH><TH>Decision</TH><TH /></TR></THead>
              <TBody>
                {claims.map((c) => {
                  const name = fullName(c.employee);
                  return (
                    <TR key={c.id}>
                      <TD><Person name={name} sub={c.employee.code} href={`/people/${c.employee.id}`} /></TD>
                      <TD><ClaimTitle c={c} /></TD>
                      <TD className="whitespace-nowrap">{c.category.name}</TD>
                      <TD className="whitespace-nowrap">{fmtDate(c.expenseDate)}</TD>
                      <TD className="text-right whitespace-nowrap tabular-nums">{money(c.amount, cur)}</TD>
                      <TD><StatusBadge status={c.status} /><Payout c={c} /></TD>
                      <TD className="text-[13px] text-muted">
                        {c.decidedByName ? <div className="whitespace-nowrap" title={fmtDateTime(c.decidedAt, tz)}>{c.decidedByName} · {fmtDate(dayOf(c.decidedAt!, tz))}</div> : "—"}
                        {c.decisionNote && <div className="max-w-[220px] truncate text-xs" title={c.decisionNote}>{c.decisionNote}</div>}
                        {c.reimbursedAt && <div className="text-xs whitespace-nowrap">Reimbursed {fmtDate(dayOf(c.reimbursedAt, tz))}</div>}
                      </TD>
                      <TD className="text-right">
                        {c.status === "APPROVED" && !c.viaPayroll && !c.payslipId && (
                          <ActionButton action={markReimbursed.bind(null, c.id)} variant="primary" confirm={`Confirm that ${money(c.amount, cur)} has been paid to ${name}?`}>Mark reimbursed</ActionButton>
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pager base="/expenses" params={{ ...sp, tab: "all" }} page={page} pages={pages} total={total} />
          </>
        )}
      </Section>
    </>
  );
}

// ── Categories (admin) ──
async function Categories({ s, cur }: Ctx) {
  const cats = await db.expenseCategory.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" }, include: { _count: { select: { claims: true } } } });
  return (
    <Section padded={false}>
      {cats.length === 0 ? (
        <EmptyState icon={<Tags />} title="No expense categories yet" description="Add categories such as Travel, Meals or Fuel so employees can submit claims." />
      ) : (
        <Table>
          <THead><TR><TH>Name</TH><TH className="text-right">Maximum per claim</TH><TH className="text-right">Claims</TH><TH>Status</TH><TH /></TR></THead>
          <TBody>
            {cats.map((c) => (
              <TR key={c.id}>
                <TD className="font-medium text-ink">{c.name}</TD>
                <TD className="text-right whitespace-nowrap tabular-nums">{c.maxAmount != null ? money(c.maxAmount, cur) : <span className="text-muted">No limit</span>}</TD>
                <TD className="text-right tabular-nums">{c._count.claims}</TD>
                <TD><StatusBadge status={c.isActive ? "ACTIVE" : "INACTIVE"} /></TD>
                <TD>
                  <div className="flex justify-end gap-2">
                    <Modal trigger={<Button variant="outline" size="sm">Edit</Button>} title="Edit expense category"><CategoryForm cur={cur} category={c} /></Modal>
                    <ActionButton action={deleteCategory.bind(null, c.id)} variant="ghost" confirm={`Delete the category "${c.name}"?`} disabled={c._count.claims > 0} title={c._count.claims > 0 ? "Used by claims - make it inactive instead" : undefined}>Delete</ActionButton>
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
