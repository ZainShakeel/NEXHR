import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, Laptop, Plus, Printer, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { canManage, isAdmin } from "@/lib/permissions";
import { addDays, dayOf, diffDays, fmtDate, fmtDateTime, today, ymd } from "@/lib/dates";
import { fileUrl } from "@/lib/files";
import { cn, fullName, humanize, money } from "@/lib/format";
import { computeSettlement, customLinesOf, savedSettlementOf } from "@/lib/offboarding/settlement";
import { Badge, Button, buttonClass, Checkbox, DL, EmptyState, Field, FormGrid, Input, PageHeader, Person, Progress, Section, Select, StatusBadge, Table, TBody, TD, TH, THead, TR, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { TaskLine, type TaskRow } from "@/components/onboarding/TaskParts";
import {
  addSettlementLine, approveSeparation, cancelSeparation, completeExit, finalizeSettlement, rejectSeparation, removeSettlementLine, reopenSettlement, saveExitInterview,
} from "../actions";

export const metadata = { title: "Separation" };

export default async function SeparationPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession();
  const { id } = await params;
  const sep = await db.separation.findFirst({
    where: { id, companyId: s.companyId },
    include: { employee: { include: { designation: { select: { title: true } }, department: { select: { name: true } }, manager: { select: { firstName: true, lastName: true } } } } },
  });
  if (!sep) notFound();
  const admin = isAdmin(s);
  const own = s.employeeId === sep.employeeId;
  if (!admin && !own && !(await canManage(s, sep.employeeId))) notFound();

  const tz = s.company.timezone;
  const cur = s.company.currency;
  const now = today(tz);
  const emp = sep.employee;
  const name = fullName(emp);
  const approved = sep.status === "APPROVED";
  const [settings, tasks, assets, loans] = await Promise.all([
    db.companySettings.findUnique({ where: { companyId: s.companyId }, select: { noticePeriodDays: true } }),
    db.employeeTask.findMany({ where: { companyId: s.companyId, employeeId: emp.id, type: "OFFBOARDING" }, orderBy: [{ status: "desc" }, { dueDate: "asc" }], include: { assignee: { select: { firstName: true, lastName: true } } } }),
    db.asset.findMany({ where: { companyId: s.companyId, assignedToId: emp.id }, orderBy: { name: "asc" }, select: { id: true, name: true, tag: true, category: true, serialNumber: true } }),
    db.loan.findMany({ where: { companyId: s.companyId, employeeId: emp.id, status: "ACTIVE", balance: { gt: 0 } }, select: { balance: true } }),
  ]);
  const noticeDays = settings?.noticePeriodDays ?? 30;
  const served = diffDays(sep.lastWorkingDay, sep.noticeDate);
  const done = tasks.filter((t) => t.status !== "PENDING").length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const loanTotal = loans.reduce((a, l) => a + l.balance, 0);
  const early = now < sep.lastWorkingDay;
  const daysLeft = diffDays(sep.lastWorkingDay, now);

  const saved = sep.settledAt ? savedSettlementOf(sep.settlement) : null;
  const settlement = admin && approved ? saved ?? (await computeSettlement(s.companyId, sep, customLinesOf(sep.settlement))) : null;

  const timeline: { at: Date; title: string; text?: string | null; tone: string }[] = [
    { at: sep.createdAt, title: sep.type === "RESIGNATION" ? "Resignation submitted" : `${humanize(sep.type)} initiated`, text: `Notice date ${fmtDate(sep.noticeDate)} · proposed last working day ${fmtDate(sep.lastWorkingDay)}`, tone: "bg-sky-500" },
  ];
  if (sep.decidedAt) timeline.push({
    at: sep.decidedAt, tone: sep.status === "APPROVED" ? "bg-emerald-500" : sep.status === "REJECTED" ? "bg-red-500" : "bg-slate-400",
    title: `${sep.status === "APPROVED" ? "Approved" : sep.status === "REJECTED" ? "Rejected" : "Cancelled"}${sep.decidedByName ? ` by ${sep.decidedByName}` : ""}`, text: sep.decisionNote,
  });
  if (sep.settledAt) timeline.push({ at: sep.settledAt, title: "Final settlement finalized", text: saved && admin ? `Net ${saved.net < 0 ? "recoverable" : "payable"}: ${money(Math.abs(saved.net), cur)}` : null, tone: "bg-violet-500" });
  const exitEvent = sep.completed ? await db.jobHistory.findFirst({ where: { employeeId: emp.id, type: "EXIT" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }) : null;
  if (sep.completed) timeline.push({ at: exitEvent?.createdAt ?? emp.updatedAt, title: "Exit completed", text: `Employee marked as ${humanize(emp.status).toLowerCase()}; login deactivated`, tone: "bg-slate-700" });
  timeline.sort((a, b) => a.at.getTime() - b.at.getTime());

  return (
    <>
      <PageHeader back={{ href: own && !admin ? "/offboarding" : "/offboarding?tab=separations", label: "Offboarding" }}
        title={<span className="flex flex-wrap items-center gap-2.5">{name}{sep.completed ? <Badge tone="gray">Exit completed</Badge> : <StatusBadge status={sep.status} />}</span>}
        description={`${humanize(sep.type)} · last working day ${fmtDate(sep.lastWorkingDay)}`}
        actions={admin && <>
          {sep.status === "PENDING" && (
            <>
              <Modal trigger={<Button variant="outline" className="text-red-700 hover:bg-red-50">Reject</Button>} title="Reject separation" description={name}>
                <ActionForm action={rejectSeparation} submitLabel="Reject" submitVariant="danger">
                  <input type="hidden" name="id" value={sep.id} />
                  <Field label="Note to the employee" required><Textarea name="note" rows={3} required maxLength={1000} /></Field>
                </ActionForm>
              </Modal>
              <Modal trigger={<Button>Approve</Button>} title="Approve separation" description={`${name} moves to notice period and the default offboarding checklist is applied.`}>
                <ActionForm action={approveSeparation} submitLabel="Approve separation">
                  <input type="hidden" name="id" value={sep.id} />
                  <Field label="Last working day" required hint={`Requested: ${fmtDate(sep.lastWorkingDay)}. Full ${noticeDays}-day notice would end on ${fmtDate(addDays(sep.noticeDate, noticeDays))}.`}>
                    <Input name="lastWorkingDay" type="date" required min={ymd(sep.noticeDate)} defaultValue={ymd(sep.lastWorkingDay)} />
                  </Field>
                  <Field label="Note (optional)"><Textarea name="note" rows={2} maxLength={1000} /></Field>
                </ActionForm>
              </Modal>
            </>
          )}
          {approved && !sep.completed && (
            <Modal trigger={<Button variant="danger">Complete exit</Button>} title="Complete exit" description={`Marks ${name} as ${sep.type === "TERMINATION" ? "terminated" : "resigned"} on ${fmtDate(sep.lastWorkingDay)} and deactivates their login.`}>
              <ActionForm action={completeExit} submitLabel="Complete exit" submitVariant="danger">
                <input type="hidden" name="id" value={sep.id} />
                <div className="space-y-2">
                  {assets.length > 0 && <Warn>{assets.length} asset{assets.length === 1 ? " is" : "s are"} still assigned to {emp.firstName}: {assets.map((a) => a.name).slice(0, 4).join(", ")}{assets.length > 4 ? "…" : ""}.</Warn>}
                  {loanTotal > 0 && <Warn>Outstanding loans / advances of {money(loanTotal, cur)} have not been recovered.</Warn>}
                  {tasks.length - done > 0 && <Warn>{tasks.length - done} offboarding task{tasks.length - done === 1 ? " is" : "s are"} still open.</Warn>}
                  {!sep.settledAt && <Warn>The final settlement has not been finalized yet.</Warn>}
                  {assets.length === 0 && loanTotal === 0 && tasks.length - done === 0 && sep.settledAt && <p className="text-sm text-muted">Everything is in order: no assets, loans or open tasks remain.</p>}
                </div>
                {early && <Checkbox name="confirmEarly" required label={`The last working day is in ${daysLeft} day${daysLeft === 1 ? "" : "s"}. Complete the exit now anyway.`} />}
                <p className="text-xs text-muted">You can continue regardless of the warnings above. This cannot be undone from here.</p>
              </ActionForm>
            </Modal>
          )}
          {!sep.completed && (sep.status === "PENDING" || approved) && (
            <ActionButton action={cancelSeparation.bind(null, sep.id)} variant="ghost" size="md"
              confirm={approved ? `Cancel this approved separation? ${emp.firstName} returns to active status and open offboarding tasks are removed.` : "Cancel this separation request?"}>Cancel separation</ActionButton>
          )}
        </>} />

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-5">
          <Section title="Separation details">
            <div className="mb-5"><Person name={name} sub={[emp.code, emp.designation?.title, emp.department?.name].filter(Boolean).join(" · ")} src={fileUrl(emp.avatarFileId)} href={`/people/${emp.id}`} size={40} /></div>
            <DL cols={3} items={[
              { label: "Type", value: humanize(sep.type) },
              { label: "Notice date", value: fmtDate(sep.noticeDate) },
              { label: "Last working day", value: fmtDate(sep.lastWorkingDay) },
              { label: "Notice served", value: `${served} of ${noticeDays} days${served < noticeDays ? ` (${noticeDays - served} short)` : ""}` },
              { label: "Joined", value: fmtDate(emp.joinDate) },
              { label: "Manager", value: emp.manager ? fullName(emp.manager) : null },
              { label: "Employee status", value: <StatusBadge status={emp.status} /> },
              { label: "Decided by", value: sep.decidedByName },
              { label: "Decided on", value: sep.decidedAt ? fmtDate(dayOf(sep.decidedAt, tz)) : null },
            ]} />
            {sep.reason && (
              <div className="mt-5 border-t border-line pt-4">
                <div className="mb-1 text-xs font-medium text-muted">Reason</div>
                <p className="whitespace-pre-line text-sm text-ink">{sep.reason}</p>
              </div>
            )}
          </Section>

          {settlement && (
            <Section title="Final settlement" padded={false}
              description={saved ? `Finalized on ${fmtDateTime(sep.settledAt, tz)}` : "Live calculation — finalize to save the breakdown"}
              actions={<>
                {saved ? (
                  <>
                    <ActionButton action={reopenSettlement.bind(null, sep.id)} confirm="Reopen the settlement? Figures will be recalculated from current data.">Reopen</ActionButton>
                    <Link href={`/offboarding/${sep.id}/settlement`} className={buttonClass("primary", "sm")}><Printer className="h-3.5 w-3.5" />Settlement statement</Link>
                  </>
                ) : (
                  <>
                    <Modal trigger={<Button variant="outline" size="sm"><Plus className="h-3.5 w-3.5" />Add line</Button>} title="Add settlement line" description="For anything not calculated automatically, e.g. gratuity, bonus, pay in lieu of notice or unreturned equipment.">
                      <ActionForm action={addSettlementLine} submitLabel="Add line">
                        <input type="hidden" name="id" value={sep.id} />
                        <Field label="Description" required><Input name="label" required maxLength={120} placeholder="e.g. Gratuity" /></Field>
                        <FormGrid cols={2}>
                          <Field label="Type"><Select name="kind" defaultValue="EARNING"><option value="EARNING">Addition (+)</option><option value="DEDUCTION">Deduction (−)</option></Select></Field>
                          <Field label={`Amount (${cur})`} required><Input name="amount" type="number" min={0.01} step="any" required /></Field>
                        </FormGrid>
                        <Field label="Note"><Input name="detail" maxLength={200} /></Field>
                      </ActionForm>
                    </Modal>
                    <ActionButton action={finalizeSettlement.bind(null, sep.id)} variant="primary" confirm="Finalize the settlement with the figures shown?">Finalize settlement</ActionButton>
                  </>
                )}
              </>}>
              {settlement.lines.length === 0 ? <EmptyState title="Nothing to settle" description="No salary, leave, loan or expense amounts are outstanding. Add a custom line if needed." /> : (
                <Table>
                  <THead><TR><TH>Item</TH><TH className="text-right">Addition</TH><TH className="text-right">Deduction</TH><TH /></TR></THead>
                  <TBody>
                    {settlement.lines.map((l) => (
                      <TR key={l.key}>
                        <TD>
                          <div className="flex flex-wrap items-center gap-2 font-medium text-ink">{l.label}{l.custom && <Badge>Custom</Badge>}</div>
                          {l.detail && <div className="text-xs text-muted">{l.detail}</div>}
                        </TD>
                        <TD className="whitespace-nowrap text-right tabular-nums">{l.kind === "EARNING" ? money(l.amount, cur) : ""}</TD>
                        <TD className="whitespace-nowrap text-right tabular-nums text-red-700">{l.kind === "DEDUCTION" ? money(l.amount, cur) : ""}</TD>
                        <TD className="w-10 text-right">{l.custom && !saved && <ActionButton action={removeSettlementLine.bind(null, sep.id, l.key)} variant="ghost" size="icon" title="Remove line"><Trash2 className="h-4 w-4" /></ActionButton>}</TD>
                      </TR>
                    ))}
                    <TR className="bg-canvas/60">
                      <TD className="font-medium text-muted">Totals</TD>
                      <TD className="whitespace-nowrap text-right font-medium tabular-nums">{money(settlement.additions, cur)}</TD>
                      <TD className="whitespace-nowrap text-right font-medium tabular-nums text-red-700">{money(settlement.deductions, cur)}</TD>
                      <TD />
                    </TR>
                  </TBody>
                </Table>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4">
                <div className="text-xs text-muted">Monthly gross {money(settlement.gross, cur)} · basic {money(settlement.basic, cur)} · daily rate {money(settlement.dailyRate, cur)}</div>
                <div className="text-right">
                  <div className="text-xs font-medium text-muted">{settlement.net < 0 ? "Net recoverable from employee" : "Net payable to employee"}</div>
                  <div className={cn("text-xl font-semibold tabular-nums", settlement.net < 0 ? "text-red-700" : "text-ink")}>{money(Math.abs(settlement.net), cur)}</div>
                </div>
              </div>
              {settlement.notes.length > 0 && (
                <ul className="space-y-1 border-t border-line bg-amber-50/60 px-5 py-3 text-xs text-amber-900">{settlement.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              )}
            </Section>
          )}
          {admin && sep.status === "PENDING" && (
            <Section title="Final settlement"><p className="text-sm text-muted">The settlement calculator becomes available once the separation is approved.</p></Section>
          )}

          <Section title="Offboarding tasks" padded={false} description={tasks.length ? `${done} of ${tasks.length} done` : undefined}
            actions={admin && tasks.length > 0 && <Link href="/onboarding?tab=offboarding&show=all" className={buttonClass("outline", "sm")}>Manage tasks</Link>}>
            {tasks.length === 0 ? (
              <EmptyState title="No offboarding tasks" description={approved ? "No default offboarding checklist was found. Apply one from Onboarding & Tasks → Offboarding." : "Tasks are created from the default offboarding checklist when the separation is approved."} />
            ) : (
              <>
                <div className="px-5 py-3"><Progress value={pct} /></div>
                <ul className="divide-y divide-line border-t border-line">
                  {tasks.map((t) => <TaskLine key={t.id} task={t as TaskRow} now={now} canAct={admin || (s.employeeId != null && t.assigneeId === s.employeeId)} manage={false} />)}
                </ul>
              </>
            )}
          </Section>

          {admin && (
            <Section title="Exit interview" description="Visible to HR admins only">
              <ActionForm action={saveExitInterview} submitLabel="Save notes" resetOnSuccess={false}>
                <input type="hidden" name="id" value={sep.id} />
                <Textarea name="exitInterview" rows={6} maxLength={8000} defaultValue={sep.exitInterview ?? ""} placeholder="Reasons for leaving, feedback on the role, manager and company, suggestions, rehire eligibility…" aria-label="Exit interview notes" />
              </ActionForm>
            </Section>
          )}
        </div>

        <div className="space-y-5">
          <Section title="Timeline">
            <ol className="relative space-y-4 border-l border-line pl-5">
              {timeline.map((t, i) => (
                <li key={i} className="relative">
                  <span className={cn("absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white", t.tone)} />
                  <div className="text-sm font-medium text-ink">{t.title}</div>
                  {t.text && <div className="text-[13px] text-muted">{t.text}</div>}
                  <div className="text-xs text-muted">{fmtDateTime(t.at, tz)}</div>
                </li>
              ))}
              {approved && !sep.completed && (
                <li className="relative">
                  <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-slate-300 bg-white" />
                  <div className="text-sm font-medium text-muted">Last working day</div>
                  <div className="text-xs text-muted">{fmtDate(sep.lastWorkingDay)} · {daysLeft > 0 ? `in ${daysLeft} day${daysLeft === 1 ? "" : "s"}` : daysLeft === 0 ? "today" : `${-daysLeft} day${daysLeft === -1 ? "" : "s"} ago — exit not completed yet`}</div>
                </li>
              )}
            </ol>
          </Section>

          <Section title="Assets to return" padded={false} actions={<Link href="/assets" className={buttonClass("ghost", "sm")}>Open assets</Link>}>
            {assets.length === 0 ? <EmptyState icon={<Laptop />} title="No assets assigned" description="Nothing needs to be returned." /> : (
              <ul className="divide-y divide-line">
                {assets.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-ink">{a.name}</div>
                      <div className="truncate text-xs text-muted">{a.tag} · {a.category}{a.serialNumber ? ` · S/N ${a.serialNumber}` : ""}</div>
                    </div>
                    <Badge tone="amber">Assigned</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {(admin || own) && loanTotal > 0 && (
            <Section title="Outstanding loans">
              <p className="text-sm text-ink">{money(loanTotal, cur)} still to be recovered across {loans.length} active loan{loans.length === 1 ? "" : "s"} / advance{loans.length === 1 ? "" : "s"}.</p>
              <Link href="/loans" className="mt-2 inline-block text-[13px] font-medium text-brand-700 hover:underline">Open loans & advances</Link>
            </Section>
          )}
        </div>
      </div>
    </>
  );
}

function Warn({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{children}</span>
    </div>
  );
}
