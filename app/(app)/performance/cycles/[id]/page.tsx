import { notFound } from "next/navigation";
import { CheckCircle2, ClipboardList, Download, UserCheck, UserCog, Users } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { diffDays, fmtDate, today } from "@/lib/dates";
import { cn, fullName } from "@/lib/format";
import { RATING_LABELS } from "@/lib/performance";
import {
  Button, buttonClass, EmptyState, Field, Input, LinkButton, PageHeader, Person, Progress, Section, StatCard, StatusBadge,
  Table, TBody, TD, TH, THead, TR,
} from "@/components/ui";
import { ActionButton, ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { RatingDots } from "@/components/performance/parts";
import { closeCycle, deleteCycle, launchCycle, saveCycle, sendCycleReminders } from "../../actions";

export const metadata = { title: "Review cycle" };

const STATUS_LABEL: Record<string, string> = { PENDING_SELF: "Self-assessment due", PENDING_MANAGER: "With reviewer", COMPLETED: "Completed" };

export default async function CyclePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const cycle = await db.reviewCycle.findFirst({ where: { id, companyId: s.companyId } });
  if (!cycle) notFound();

  const reviews = await db.review.findMany({
    where: { cycleId: cycle.id, companyId: s.companyId },
    include: {
      employee: { select: { firstName: true, lastName: true, code: true, avatarFileId: true, department: { select: { name: true } }, designation: { select: { title: true } } } },
      reviewer: { select: { firstName: true, lastName: true } },
    },
    orderBy: [{ employee: { firstName: "asc" } }, { employee: { lastName: "asc" } }],
  });
  const total = reviews.length;
  const pendingSelf = reviews.filter((r) => r.status === "PENDING_SELF").length;
  const pendingManager = reviews.filter((r) => r.status === "PENDING_MANAGER").length;
  const completed = reviews.filter((r) => r.status === "COMPLETED");
  const noReviewer = reviews.filter((r) => r.status === "PENDING_MANAGER" && !r.reviewerId).length;
  const pct = total ? Math.round((completed.length / total) * 100) : 0;
  const rated = completed.filter((r) => r.finalRating != null);
  const avg = rated.length ? rated.reduce((a, r) => a + (r.finalRating ?? 0), 0) / rated.length : null;
  const dist = [5, 4, 3, 2, 1].map((n) => ({ n, count: rated.filter((r) => Math.round(r.finalRating!) === n).length }));
  const maxCount = Math.max(1, ...dist.map((d) => d.count));

  const filter = ["PENDING_SELF", "PENDING_MANAGER", "COMPLETED"].includes(sp.status ?? "") ? sp.status! : "";
  const rows = filter ? reviews.filter((r) => r.status === filter) : reviews;
  const daysLeft = diffDays(cycle.dueDate, today(s.company.timezone));
  const active = cycle.status === "ACTIVE";

  return (
    <>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2">{cycle.name}<StatusBadge status={cycle.status} /></span>}
        description={`Review period ${fmtDate(cycle.periodStart)} – ${fmtDate(cycle.periodEnd)} · due ${fmtDate(cycle.dueDate)}${active ? (daysLeft > 0 ? ` (${daysLeft} day${daysLeft === 1 ? "" : "s"} left)` : daysLeft === 0 ? " (today)" : ` (${-daysLeft} day${daysLeft === -1 ? "" : "s"} overdue)`) : ""}`}
        back={{ href: "/performance?tab=cycles", label: "Review cycles" }}
        actions={
          <>
            {cycle.status !== "CLOSED" && (
              <Modal trigger={<Button variant="outline">Edit</Button>} title="Edit review cycle" description={active ? "The review period cannot be changed after launch." : undefined}>
                <ActionForm action={saveCycle} submitLabel="Save changes" resetOnSuccess={false}>
                  <input type="hidden" name="id" value={cycle.id} />
                  <Field label="Name" required><Input name="name" required maxLength={120} defaultValue={cycle.name} /></Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Period start" required><Input type="date" name="periodStart" required readOnly={active} defaultValue={cycle.periodStart.toISOString().slice(0, 10)} /></Field>
                    <Field label="Period end" required><Input type="date" name="periodEnd" required readOnly={active} defaultValue={cycle.periodEnd.toISOString().slice(0, 10)} /></Field>
                  </div>
                  <Field label="Due date" required><Input type="date" name="dueDate" required defaultValue={cycle.dueDate.toISOString().slice(0, 10)} /></Field>
                </ActionForm>
              </Modal>
            )}
            {cycle.status === "DRAFT" && (
              <>
                <ActionButton action={deleteCycle.bind(null, cycle.id)} size="md" variant="ghost" confirm="Delete this draft cycle?">Delete</ActionButton>
                <ActionButton action={launchCycle.bind(null, cycle.id)} size="md" variant="primary" confirm={`Launch "${cycle.name}"? A review is created for every active employee and everyone is notified.`}>Launch cycle</ActionButton>
              </>
            )}
            {cycle.status !== "DRAFT" && <a href={`/performance/cycles/${cycle.id}/export`} download className={buttonClass("outline")}><Download className="h-4 w-4" />Export CSV</a>}
            {active && (
              <>
                <ActionButton action={sendCycleReminders.bind(null, cycle.id)} size="md" confirm="Send a reminder to everyone with a pending self-assessment or manager review?">Send reminders</ActionButton>
                <ActionButton action={closeCycle.bind(null, cycle.id)} size="md" variant="danger"
                  confirm={total - completed.length > 0 ? `${total - completed.length} review(s) are still pending and will stay incomplete. Close the cycle anyway?` : "Close this cycle? Reviews become read-only."}>Close cycle</ActionButton>
              </>
            )}
          </>
        }
      />

      {cycle.status === "DRAFT" ? (
        <Section>
          <EmptyState icon={<ClipboardList />} title="This cycle has not been launched"
            description="Launching creates one review for every active or probation employee who joined before the period end, with their manager as the reviewer, and notifies everyone."
            action={<ActionButton action={launchCycle.bind(null, cycle.id)} size="md" variant="primary" confirm={`Launch "${cycle.name}" now?`}>Launch cycle</ActionButton>} />
        </Section>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Reviews" value={total} hint={<span className="mt-1.5 flex items-center gap-2"><span className="w-24"><Progress value={pct} /></span>{pct}% complete</span>} icon={<Users />} />
            <StatCard label="Pending self-assessment" value={pendingSelf} icon={<UserCog />} tone="amber" href={`/performance/cycles/${cycle.id}?status=PENDING_SELF`} />
            <StatCard label="Pending manager review" value={pendingManager} hint={noReviewer ? `${noReviewer} without a reviewer — complete as admin` : undefined} icon={<UserCheck />} tone="blue" href={`/performance/cycles/${cycle.id}?status=PENDING_MANAGER`} />
            <StatCard label="Completed" value={completed.length} hint={avg != null ? `Average rating ${avg.toFixed(1)} / 5` : undefined} icon={<CheckCircle2 />} tone="green" href={`/performance/cycles/${cycle.id}?status=COMPLETED`} />
          </div>

          <Section title="Rating distribution" description={rated.length ? `Final ratings of ${rated.length} completed review${rated.length === 1 ? "" : "s"}` : undefined}>
            {rated.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted">Ratings appear here as reviews are completed.</p>
            ) : (
              <div className="space-y-2.5">
                {dist.map((d) => (
                  <div key={d.n} className="flex items-center gap-3 text-sm">
                    <div className="w-44 shrink-0 text-ink"><span className="font-semibold tabular-nums">{d.n}</span> <span className="text-muted">· {RATING_LABELS[d.n]}</span></div>
                    <div className="h-5 flex-1 overflow-hidden rounded-md bg-slate-100">
                      <div className={cn("h-full rounded-md", d.n >= 4 ? "bg-brand-500" : d.n === 3 ? "bg-sky-500" : "bg-amber-500")} style={{ width: `${(d.count / maxCount) * 100}%` }} />
                    </div>
                    <div className="w-16 shrink-0 text-right tabular-nums text-muted">{d.count} <span className="text-xs">({Math.round((d.count / rated.length) * 100)}%)</span></div>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Reviews" padded={false}
            actions={
              <form method="get" className="no-print">
                <AutoSubmitSelect name="status" defaultValue={filter} aria-label="Status">
                  <option value="">All statuses</option>
                  <option value="PENDING_SELF">Self-assessment due</option>
                  <option value="PENDING_MANAGER">With reviewer</option>
                  <option value="COMPLETED">Completed</option>
                </AutoSubmitSelect>
              </form>
            }>
            {rows.length === 0 ? (
              <EmptyState icon={<ClipboardList />} title="No reviews match" description={filter ? "No reviews have this status." : "No reviews were created for this cycle."} />
            ) : (
              <Table>
                <THead><TR><TH>Employee</TH><TH>Department</TH><TH>Reviewer</TH><TH>Status</TH><TH>Self</TH><TH>Final rating</TH><TH /></TR></THead>
                <TBody>
                  {rows.map((r) => {
                    const needsAdmin = active && r.status === "PENDING_MANAGER" && !r.reviewerId;
                    return (
                      <TR key={r.id}>
                        <TD><Person name={fullName(r.employee)} sub={r.employee.designation?.title ?? r.employee.code} src={r.employee.avatarFileId ? `/api/files/${r.employee.avatarFileId}` : null} href={`/performance/reviews/${r.id}`} /></TD>
                        <TD className="text-muted">{r.employee.department?.name ?? "—"}</TD>
                        <TD>{r.reviewer ? fullName(r.reviewer) : <span className="text-amber-700">None (HR completes)</span>}</TD>
                        <TD><StatusBadge status={r.status} label={STATUS_LABEL[r.status]} /></TD>
                        <TD><RatingDots value={r.selfRating} /></TD>
                        <TD><RatingDots value={r.finalRating} /></TD>
                        <TD className="text-right">
                          <LinkButton href={`/performance/reviews/${r.id}`} size="sm" variant={needsAdmin ? "primary" : "outline"}>{needsAdmin ? "Complete" : "Open"}</LinkButton>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )}
          </Section>
        </div>
      )}
    </>
  );
}
