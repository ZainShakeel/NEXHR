import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarPlus, Download, FileText, Mail, Phone, UserCheck } from "lucide-react";
import { db } from "@/lib/db";
import { isAdmin } from "@/lib/permissions";
import { dayOf, fmtDate, fmtDateTime, timeAgo, today, ymd } from "@/lib/dates";
import { fileUrl } from "@/lib/files";
import { fullName, humanize, money } from "@/lib/format";
import {
  candidateScope, EMPLOYMENT_LABEL, EMPLOYMENT_TYPES, INTERVIEW_MODE_LABEL, INTERVIEW_MODES, loadJobOptions, requireRecruiter, SOURCE_LABEL, splitName,
  STAGE_LABEL, WORK_MODE_LABEL, WORK_MODES,
} from "@/lib/recruitment";
import { Badge, Button, buttonClass, Checkbox, DL, EmptyState, Field, FormGrid, Input, PageHeader, Section, Select, StatusBadge, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { Stars } from "@/components/recruitment/forms";
import { InterviewOutcome } from "@/components/recruitment/InterviewOutcome";
import { RatingInput, StageSelect } from "@/components/recruitment/widgets";
import { addNote, deleteCandidate, hireCandidate, makeOffer, moveStage, rejectCandidate, scheduleInterview, setRating } from "../../actions";

export const metadata = { title: "Candidate" };

export default async function CandidatePage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRecruiter();
  const { id } = await params;
  const admin = isAdmin(s);
  const include = {
    job: { include: { department: { select: { name: true } }, branch: { select: { name: true, city: true } } } },
    interviews: { orderBy: { scheduledAt: "desc" as const }, include: { interviewer: { select: { firstName: true, lastName: true } } } },
    activities: { orderBy: { createdAt: "desc" as const } },
  };
  let c = await db.candidate.findFirst({ where: { id, ...candidateScope(s) }, include });
  // Interviewers outside the hiring team get a limited, read-only view of the candidates they interview.
  let limited = false;
  if (!c && s.employeeId) {
    c = await db.candidate.findFirst({ where: { id, companyId: s.companyId, interviews: { some: { interviewerId: s.employeeId } } }, include });
    limited = true;
  }
  if (!c) notFound();

  const tz = s.company.timezone;
  const cur = s.company.currency;
  const now = today(tz);
  const hired = c.stage === "HIRED" || Boolean(c.employeeId);
  const closed = hired || c.stage === "REJECTED";
  const [options, employee] = await Promise.all([
    limited ? null : loadJobOptions(s.companyId),
    c.employeeId ? db.employee.findFirst({ where: { id: c.employeeId, companyId: s.companyId }, select: { id: true, code: true, firstName: true, lastName: true } }) : null,
  ]);
  const nm = splitName(c.name);
  const resume = fileUrl(c.resumeFileId);

  return (
    <>
      <PageHeader back={limited ? { href: "/recruitment?tab=interviews", label: "Interviews" } : { href: "/recruitment?tab=candidates", label: "Candidates" }}
        title={<span className="flex flex-wrap items-center gap-2.5">{c.name}<StatusBadge status={c.stage} label={STAGE_LABEL[c.stage]} /></span>}
        description={<>Applied for {limited ? <strong className="font-medium text-ink">{c.job.title}</strong> : <Link href={`/recruitment/jobs/${c.jobId}`} className="font-medium text-brand-700 hover:underline">{c.job.title}</Link>} on {fmtDate(dayOf(c.createdAt, tz))}</>}
        actions={!limited && <>
          {!closed && options && (
            <Modal trigger={<Button variant="outline"><CalendarPlus className="h-4 w-4" />Schedule interview</Button>} title="Schedule interview" description={`${c.name} — ${c.job.title}`} size="lg">
              <ActionForm action={scheduleInterview} submitLabel="Schedule">
                <input type="hidden" name="candidateId" value={c.id} />
                <FormGrid cols={2}>
                  <Field label="Title"><Input name="title" defaultValue={c.interviews.length === 0 ? "First interview" : `Interview round ${c.interviews.length + 1}`} maxLength={100} /></Field>
                  <Field label="Interviewer" hint="Gets a notification"><Select name="interviewerId" defaultValue={c.job.hiringManagerId ?? ""}><option value="">Unassigned</option>{options.employees.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</Select></Field>
                  <Field label="Date and time" required hint={`In ${tz}`}><Input name="scheduledAt" type="datetime-local" required /></Field>
                  <Field label="Duration (minutes)"><Input name="durationMin" type="number" min={5} max={480} step={5} defaultValue={45} /></Field>
                  <Field label="Format"><Select name="mode" defaultValue="ONSITE">{INTERVIEW_MODES.map((m) => <option key={m} value={m}>{INTERVIEW_MODE_LABEL[m]}</option>)}</Select></Field>
                  <Field label="Location or meeting link"><Input name="location" maxLength={300} placeholder="Office address, Meet/Zoom link or phone number" /></Field>
                </FormGrid>
                <Checkbox name="emailCandidate" defaultChecked label={`E-mail the invitation to ${c.email}`} />
              </ActionForm>
            </Modal>
          )}
          {admin && !hired && (
            <Modal trigger={<Button variant="outline">Make offer</Button>} title="Make offer" description="Records the offer and moves the candidate to the Offer stage.">
              <ActionForm action={makeOffer} submitLabel="Save offer">
                <input type="hidden" name="candidateId" value={c.id} />
                <Field label={`Offered salary (${cur} / month)`} required hint={c.expectedSalary ? `Candidate expects ${money(c.expectedSalary, cur)}` : undefined}>
                  <Input name="offeredSalary" type="number" min={1} step="any" required defaultValue={c.offeredSalary ?? c.expectedSalary ?? ""} />
                </Field>
                <FormGrid cols={2}>
                  <Field label="Offer date" required><Input name="offerDate" type="date" required defaultValue={ymd(c.offerDate ?? now)} /></Field>
                  <Field label="Proposed joining date"><Input name="joiningDate" type="date" defaultValue={ymd(c.joiningDate)} /></Field>
                </FormGrid>
                <Checkbox name="emailCandidate" defaultChecked label={`E-mail the offer to ${c.email}`} />
              </ActionForm>
            </Modal>
          )}
          {!closed && (
            <Modal trigger={<Button variant="outline" className="text-red-700 hover:bg-red-50">Reject</Button>} title="Reject candidate" description={`${c.name} — ${c.job.title}`}>
              <ActionForm action={rejectCandidate} submitLabel="Reject candidate" submitVariant="danger">
                <input type="hidden" name="candidateId" value={c.id} />
                <Field label="Reason" required hint="Internal only — it is not included in the e-mail."><Textarea name="reason" required rows={3} placeholder="e.g. Not enough experience with …" /></Field>
                <Checkbox name="emailCandidate" label={`Send a courteous rejection e-mail to ${c.email}`} />
              </ActionForm>
            </Modal>
          )}
          {admin && !closed && options && (
            <Modal trigger={<Button><UserCheck className="h-4 w-4" />Hire and create employee</Button>} title="Hire and create employee" size="xl"
              description="Creates the employee record and login, leave balances, salary structure and onboarding checklist, then marks the candidate as hired.">
              <ActionForm action={hireCandidate} submitLabel="Create employee" resetOnSuccess={false}>
                <input type="hidden" name="candidateId" value={c.id} />
                <FormGrid cols={3}>
                  <Field label="First name" required><Input name="firstName" required defaultValue={nm.firstName} maxLength={80} /></Field>
                  <Field label="Last name"><Input name="lastName" defaultValue={nm.lastName} maxLength={80} /></Field>
                  <Field label="Work e-mail" required hint="Becomes the login; the welcome e-mail is sent here"><Input name="email" type="email" required defaultValue={c.email} /></Field>
                  <Field label="Joining date" required><Input name="joinDate" type="date" required defaultValue={ymd(c.joiningDate ?? now)} /></Field>
                  <Field label="Department"><Select name="departmentId" defaultValue={c.job.departmentId ?? ""}><option value="">Not set</option>{options.departments.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></Field>
                  <Field label="Designation"><Select name="designationId" defaultValue={c.job.designationId ?? ""}><option value="">Not set</option>{options.designations.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></Field>
                  <Field label="Branch"><Select name="branchId" defaultValue={c.job.branchId ?? ""}><option value="">Not set</option>{options.branches.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></Field>
                  <Field label="Reports to"><Select name="managerId" defaultValue={c.job.hiringManagerId ?? ""}><option value="">No manager</option>{options.employees.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></Field>
                  <Field label="Employment type"><Select name="employmentType" defaultValue={c.job.employmentType}>{EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{EMPLOYMENT_LABEL[t]}</option>)}</Select></Field>
                  <Field label="Work mode"><Select name="workMode" defaultValue={(WORK_MODES as readonly string[]).includes(c.job.workMode) ? c.job.workMode : "ONSITE"}>{WORK_MODES.map((t) => <option key={t} value={t}>{WORK_MODE_LABEL[t]}</option>)}</Select></Field>
                  <Field label={`Basic salary (${cur} / month)`} hint={c.offeredSalary ? `Offer: ${money(c.offeredSalary, cur)}. Default allowances are added on top.` : "Leave empty to set the salary later."}>
                    <Input name="basicSalary" type="number" min={0} step="any" defaultValue={c.offeredSalary ?? ""} />
                  </Field>
                </FormGrid>
              </ActionForm>
            </Modal>
          )}
        </>} />

      {employee && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>Hired — converted into employee <strong>{fullName(employee)}</strong> ({employee.code}).</span>
          <span className="flex gap-2">
            <Link href={`/people/${employee.id}`} className={buttonClass("outline", "sm")}>Open employee profile</Link>
            <Link href="/onboarding?tab=onboarding" className={buttonClass("outline", "sm")}>Onboarding tasks</Link>
          </span>
        </div>
      )}
      {c.stage === "REJECTED" && c.rejectionReason && !limited && (
        <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><strong>Rejected.</strong> {c.rejectionReason}</div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-5">
          <Section title="Profile" actions={resume && <a href={`${resume}?download`} className={buttonClass("outline", "sm")}><Download className="h-3.5 w-3.5" />Download resume</a>}>
            <div className="mb-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1.5 text-brand-700 hover:underline"><Mail className="h-4 w-4" />{c.email}</a>
              {c.phone && <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1.5 text-brand-700 hover:underline"><Phone className="h-4 w-4" />{c.phone}</a>}
              {resume && <a href={resume} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-brand-700 hover:underline"><FileText className="h-4 w-4" />View resume</a>}
            </div>
            <DL cols={3} items={[
              { label: "Current company", value: c.currentCompany },
              { label: "Source", value: SOURCE_LABEL[c.source] ?? humanize(c.source) },
              { label: "Notice period", value: c.noticePeriodDays != null ? `${c.noticePeriodDays} day${c.noticePeriodDays === 1 ? "" : "s"}` : null },
              ...(limited ? [] : [
                { label: "Current salary", value: c.currentSalary != null ? money(c.currentSalary, cur) : null },
                { label: "Expected salary", value: c.expectedSalary != null ? money(c.expectedSalary, cur) : null },
                { label: "Location", value: c.job.branch ? c.job.branch.city || c.job.branch.name : null },
              ]),
            ]} />
            {c.coverLetter && (
              <div className="mt-5 border-t border-line pt-4">
                <div className="mb-1 text-xs font-medium text-muted">Cover letter / notes</div>
                <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{c.coverLetter}</p>
              </div>
            )}
            {!resume && <p className="mt-4 text-xs text-muted">No resume was uploaded.</p>}
          </Section>

          <Section title="Interviews" padded={false}>
            {c.interviews.length === 0 ? <EmptyState icon={<CalendarPlus />} title="No interviews yet" description={closed || limited ? undefined : "Use \"Schedule interview\" to invite the candidate."} /> : (
              <ul className="divide-y divide-line">
                {c.interviews.map((iv) => {
                  const mine = admin || (s.employeeId != null && iv.interviewerId === s.employeeId);
                  const awaiting = iv.status === "SCHEDULED" && iv.scheduledAt < new Date();
                  return (
                    <li key={iv.id} className="px-5 py-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 font-medium text-ink">{iv.title}{awaiting ? <Badge tone="amber">Awaiting feedback</Badge> : <StatusBadge status={iv.status} />}</div>
                          <div className="mt-0.5 text-[13px] text-muted">
                            {fmtDateTime(iv.scheduledAt, tz)} · {iv.durationMin} min · {INTERVIEW_MODE_LABEL[iv.mode] ?? humanize(iv.mode)}
                            {iv.interviewer ? ` · with ${fullName(iv.interviewer)}` : ""}
                          </div>
                          {iv.location && <div className="mt-0.5 break-all text-[13px] text-muted">{iv.location}</div>}
                        </div>
                        {mine && <InterviewOutcome interviewId={iv.id} title={iv.title} candidateName={c.name} status={iv.status} rating={iv.rating} feedback={iv.feedback} />}
                      </div>
                      {(iv.rating || iv.feedback) && (!limited || mine) && (
                        <div className="mt-2 rounded-lg bg-canvas px-3 py-2">
                          {iv.rating ? <Stars value={iv.rating} /> : null}
                          {iv.feedback && <p className="mt-1 whitespace-pre-line text-[13px] text-ink">{iv.feedback}</p>}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          {!limited && (
            <Section title="Activity">
              <ActionForm action={addNote} submitLabel="Add note" className="mb-5">
                <input type="hidden" name="candidateId" value={c.id} />
                <Textarea name="text" rows={2} required maxLength={2000} placeholder="Add a note for the hiring team…" aria-label="Note" />
              </ActionForm>
              {c.activities.length === 0 ? <p className="text-sm text-muted">No activity yet.</p> : (
                <ol className="relative space-y-4 border-l border-line pl-5">
                  {c.activities.map((a) => (
                    <li key={a.id} className="relative">
                      <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand-500" />
                      <p className="whitespace-pre-line text-sm text-ink">{a.text}</p>
                      <p className="text-xs text-muted" title={fmtDateTime(a.createdAt, tz)}>{a.byName ?? "System"} · {timeAgo(a.createdAt)}</p>
                    </li>
                  ))}
                </ol>
              )}
            </Section>
          )}
        </div>

        <div className="space-y-5">
          {!limited && (
            <Section title="Stage and rating">
              <div className="space-y-4">
                <div>
                  <div className="mb-1 text-xs font-medium text-muted">Pipeline stage</div>
                  <StageSelect candidateId={c.id} stage={c.stage} action={moveStage} className="h-9 w-full text-sm" />
                  {hired ? <p className="mt-1 text-xs text-muted">Hired candidates are locked.</p> : <p className="mt-1 text-xs text-muted">Every change is recorded in the activity timeline.</p>}
                </div>
                <div>
                  <div className="mb-1 text-xs font-medium text-muted">Overall rating</div>
                  <RatingInput candidateId={c.id} rating={c.rating} action={setRating} />
                </div>
              </div>
            </Section>
          )}
          {!limited && (c.offeredSalary != null || c.offerDate) && (
            <Section title="Offer">
              <DL cols={1} items={[
                { label: "Offered salary", value: c.offeredSalary != null ? `${money(c.offeredSalary, cur)} / month` : null },
                { label: "Offer date", value: c.offerDate ? fmtDate(c.offerDate) : null },
                { label: hired ? "Joining date" : "Proposed joining date", value: c.joiningDate ? fmtDate(c.joiningDate) : null },
              ]} />
            </Section>
          )}
          <Section title="Job">
            <DL cols={1} items={[
              { label: "Position", value: limited ? c.job.title : <Link href={`/recruitment/jobs/${c.jobId}`} className="font-medium text-brand-700 hover:underline">{c.job.title}</Link> },
              { label: "Department", value: c.job.department?.name },
              { label: "Type", value: `${EMPLOYMENT_LABEL[c.job.employmentType]} · ${WORK_MODE_LABEL[c.job.workMode] ?? humanize(c.job.workMode)}` },
              { label: "Job status", value: <StatusBadge status={c.job.status} /> },
            ]} />
          </Section>
          {admin && !hired && (
            <div className="text-right">
              <ActionButton action={deleteCandidate.bind(null, c.id)} confirm={`Permanently delete ${c.name} and their application? This cannot be undone.`} variant="ghost" className="text-red-700">Delete candidate</ActionButton>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
