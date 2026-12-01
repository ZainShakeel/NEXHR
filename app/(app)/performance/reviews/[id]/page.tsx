import { notFound } from "next/navigation";
import { Clock, Info } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { parseCompetencies, RATING_LABELS } from "@/lib/performance";
import { Card, DL, Field, FormGrid, PageHeader, Progress, Section, StatusBadge, Table, TBody, TD, TH, THead, TR, Textarea } from "@/components/ui";
import { ActionForm, PrintButton } from "@/components/ui/client";
import { RatingDots, RatingSelect } from "@/components/performance/parts";
import { completeReview, submitSelfReview } from "../../actions";

export const metadata = { title: "Performance review" };

function Prose({ label, text }: { label: string; text: string | null }) {
  return (
    <div>
      <div className="text-xs font-medium text-muted">{label}</div>
      <p className="mt-1 whitespace-pre-line break-words text-sm text-ink">{text?.trim() ? text : "—"}</p>
    </div>
  );
}
function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="no-print mb-5 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <Info className="mt-0.5 h-4 w-4 shrink-0" /><div>{children}</div>
    </div>
  );
}

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession();
  const { id } = await params;
  const admin = isAdmin(s);
  const review = await db.review.findFirst({
    where: { id, companyId: s.companyId },
    include: {
      cycle: true,
      employee: { select: { id: true, firstName: true, lastName: true, code: true, joinDate: true, designation: { select: { title: true } }, department: { select: { name: true } } } },
      reviewer: { select: { firstName: true, lastName: true } },
    },
  });
  if (!review) notFound();
  const isSubject = !!s.employeeId && review.employeeId === s.employeeId;
  const isReviewer = !!s.employeeId && review.reviewerId === s.employeeId;
  if (!isSubject && !isReviewer && !admin) notFound();

  const tz = s.company.timezone;
  const { cycle, employee } = review;
  const open = cycle.status === "ACTIVE";
  const comps = parseCompetencies(review.competencies);
  const completed = review.status === "COMPLETED";
  const selfDone = review.status !== "PENDING_SELF";
  const showSelfForm = isSubject && open && review.status === "PENDING_SELF";
  const showManagerForm = !isSubject && (isReviewer || admin) && open && review.status === "PENDING_MANAGER";

  const goals = await db.goal.findMany({
    where: {
      companyId: s.companyId, employeeId: review.employeeId, status: { not: "CANCELLED" },
      OR: [{ dueDate: { gte: cycle.periodStart, lte: cycle.periodEnd } }, { dueDate: null }],
    },
    orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
  });
  const back = isSubject ? { href: "/performance?tab=reviews", label: "My reviews" } : admin ? { href: `/performance/cycles/${cycle.id}`, label: cycle.name } : { href: "/performance?tab=give", label: "Reviews to give" };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={`${cycle.name} — ${fullName(employee)}`} description={`Review period ${fmtDate(cycle.periodStart)} – ${fmtDate(cycle.periodEnd)}`} back={back} actions={<PrintButton />} />

      {!open && !completed && <Notice>This review cycle is {cycle.status === "CLOSED" ? "closed" : "not launched yet"}, so the review can no longer be changed.</Notice>}
      {isSubject && open && review.status === "PENDING_MANAGER" && (
        <Notice>Your self-assessment was submitted on {fmtDateTime(review.submittedAt, tz)}. {review.reviewer ? `${fullName(review.reviewer)} will` : "HR will"} now add their assessment.</Notice>
      )}
      {!isSubject && open && review.status === "PENDING_SELF" && (
        <Notice>{employee.firstName} has not submitted the self-assessment yet. You can add your assessment once it is in.</Notice>
      )}
      {isSubject && admin && open && review.status === "PENDING_MANAGER" && !review.reviewerId && (
        <Notice>No reviewer is assigned to you. Another administrator has to complete this review.</Notice>
      )}

      <Card className="print-area mb-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted">{s.company.name} · Performance review</div>
            <div className="mt-1 text-lg font-semibold text-ink">{fullName(employee)}</div>
            <div className="text-sm text-muted">{[employee.designation?.title, employee.department?.name, employee.code].filter(Boolean).join(" · ")}</div>
          </div>
          <div className="text-right">
            <StatusBadge status={review.status} label={review.status === "PENDING_SELF" ? "Self-assessment due" : review.status === "PENDING_MANAGER" ? "With reviewer" : undefined} />
            {completed && <div className="mt-2"><div className="text-xs text-muted">Final rating</div><RatingDots value={review.finalRating} showLabel /></div>}
          </div>
        </div>
        <div className="pt-4">
          <DL cols={3} items={[
            { label: "Cycle", value: cycle.name },
            { label: "Review period", value: `${fmtDate(cycle.periodStart)} – ${fmtDate(cycle.periodEnd)}` },
            { label: "Due date", value: fmtDate(cycle.dueDate) },
            { label: "Reviewer", value: review.reviewer ? fullName(review.reviewer) : "HR (no manager assigned)" },
            { label: "Self-assessment submitted", value: review.submittedAt ? fmtDateTime(review.submittedAt, tz) : "Not yet" },
            { label: "Review completed", value: review.completedAt ? fmtDateTime(review.completedAt, tz) : "Not yet" },
          ]} />
        </div>

        {selfDone && (
          <div className="mt-6 space-y-4 border-t border-line pt-5">
            <h2 className="text-[15px] font-semibold text-ink">Self-assessment</h2>
            <Prose label="Key achievements" text={review.achievements} />
            <Prose label="Comments" text={review.selfComments} />
            <div><div className="text-xs font-medium text-muted">Overall self rating</div><div className="mt-1"><RatingDots value={review.selfRating} showLabel /></div></div>
          </div>
        )}

        {selfDone && (
          <div className="mt-6 border-t border-line pt-5">
            <h2 className="mb-3 text-[15px] font-semibold text-ink">Competencies</h2>
            <div className="overflow-hidden rounded-lg border border-line">
              <Table>
                <THead><TR><TH>Competency</TH><TH>Self</TH><TH>Reviewer</TH></TR></THead>
                <TBody>
                  {comps.map((c) => (
                    <TR key={c.name}><TD className="font-medium text-ink">{c.name}</TD><TD><RatingDots value={c.self} /></TD><TD>{completed ? <RatingDots value={c.manager} /> : <span className="text-muted">Pending</span>}</TD></TR>
                  ))}
                </TBody>
              </Table>
            </div>
          </div>
        )}

        {completed && (
          <div className="mt-6 space-y-4 border-t border-line pt-5">
            <h2 className="text-[15px] font-semibold text-ink">Reviewer assessment</h2>
            <div><div className="text-xs font-medium text-muted">Overall rating (final)</div><div className="mt-1"><RatingDots value={review.managerRating} showLabel /></div></div>
            <Prose label="Comments" text={review.managerComments} />
            <Prose label="Areas for improvement" text={review.improvementAreas} />
            <div className="hidden grid-cols-2 gap-10 pt-10 text-xs text-muted print:grid">
              <div className="border-t border-slate-400 pt-1">Employee signature</div>
              <div className="border-t border-slate-400 pt-1">Reviewer signature</div>
            </div>
          </div>
        )}

        {!selfDone && !showSelfForm && (
          <div className="mt-6 flex items-center gap-2 border-t border-line pt-5 text-sm text-muted"><Clock className="h-4 w-4" />The self-assessment has not been submitted yet.</div>
        )}
      </Card>

      {showSelfForm && (
        <Section className="no-print mb-5" title="Your self-assessment" description={`Due ${fmtDate(cycle.dueDate)}. Once submitted it goes to ${review.reviewer ? fullName(review.reviewer) : "HR"} and can no longer be edited.`}>
          <ActionForm action={submitSelfReview} submitLabel="Submit self-assessment" resetOnSuccess={false}>
            <input type="hidden" name="id" value={review.id} />
            <Field label="Key achievements" required hint="What did you deliver in this period? Mention results and numbers where you can.">
              <Textarea name="achievements" rows={5} required />
            </Field>
            <Field label="Comments" hint="Challenges, support you need, or anything else your reviewer should know.">
              <Textarea name="selfComments" rows={3} />
            </Field>
            <div>
              <div className="mb-2 text-[13px] font-medium text-ink">Rate yourself on each competency <span className="text-red-500">*</span></div>
              <FormGrid cols={3}>
                {comps.map((c, i) => <Field key={c.name} label={c.name}><RatingSelect name={`comp_${i}`} /></Field>)}
              </FormGrid>
            </div>
            <Field label="Overall self rating" required className="max-w-xs"><RatingSelect name="selfRating" /></Field>
          </ActionForm>
        </Section>
      )}

      {showManagerForm && (
        <Section className="no-print mb-5" title={isReviewer ? "Your assessment" : "Complete this review"}
          description={isReviewer ? "The final rating is the overall rating you give below." : "You are completing this review as an administrator. The final rating is the overall rating you give below."}>
          <ActionForm action={completeReview} submitLabel="Complete review" resetOnSuccess={false}>
            <input type="hidden" name="id" value={review.id} />
            <div>
              <div className="mb-2 text-[13px] font-medium text-ink">Competency ratings <span className="text-red-500">*</span></div>
              <FormGrid cols={3}>
                {comps.map((c, i) => (
                  <Field key={c.name} label={c.name} hint={c.self ? `Self rating: ${c.self} — ${RATING_LABELS[c.self]}` : undefined}><RatingSelect name={`comp_${i}`} /></Field>
                ))}
              </FormGrid>
            </div>
            <Field label="Overall rating" required className="max-w-xs" hint="This becomes the final rating."><RatingSelect name="managerRating" /></Field>
            <Field label="Comments" required hint="Summarise performance against goals and expectations."><Textarea name="managerComments" rows={4} required /></Field>
            <Field label="Areas for improvement"><Textarea name="improvementAreas" rows={3} /></Field>
          </ActionForm>
        </Section>
      )}

      <Section className="no-print" title="Goals for this period" description="Goals due within the review period, plus goals without a due date." padded={false}>
        {goals.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-muted">No goals were recorded for this period.</div>
        ) : (
          <Table>
            <THead><TR><TH>Goal</TH><TH>Due</TH><TH>Weight</TH><TH>Progress</TH><TH>Status</TH></TR></THead>
            <TBody>
              {goals.map((g) => (
                <TR key={g.id}>
                  <TD><div className="font-medium text-ink">{g.title}</div>{g.description && <div className="max-w-md truncate text-xs text-muted">{g.description}</div>}</TD>
                  <TD className="whitespace-nowrap">{g.dueDate ? fmtDate(g.dueDate) : <span className="text-muted">—</span>}</TD>
                  <TD className="tabular-nums">{g.weight}</TD>
                  <TD><div className="flex min-w-[120px] items-center gap-2"><span className="w-16"><Progress value={g.progress} /></span><span className="text-[13px] tabular-nums text-muted">{g.progress}%</span></div></TD>
                  <TD><StatusBadge status={g.status} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>
    </div>
  );
}
