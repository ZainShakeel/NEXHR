import Link from "next/link";
import type { CandidateStage, JobStatus, Prisma } from "@prisma/client";
import { Briefcase, CalendarClock, ExternalLink, FileText, Globe, MapPin, UserPlus, Users } from "lucide-react";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { dayOf, fmtDate, fmtDateTime } from "@/lib/dates";
import { fileUrl } from "@/lib/files";
import { fullName, humanize } from "@/lib/format";
import {
  candidateScope, EMPLOYMENT_LABEL, INTERVIEW_MODE_LABEL, JOB_STATUSES, jobScope, loadJobOptions, requireRecruiter, SOURCE_LABEL, SOURCES,
  STAGE_LABEL, STAGES, WORK_MODE_LABEL, type Stage,
} from "@/lib/recruitment";
import { Badge, Button, buttonClass, Card, EmptyState, FilterBar, Input, PageHeader, Section, StatusBadge, Table, TBody, TD, TH, THead, TR, Tabs } from "@/components/ui";
import { ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { CandidateFields, JobFields, Stars, type JobOptions, type Option } from "@/components/recruitment/forms";
import { JobActions } from "@/components/recruitment/JobActions";
import { KanbanBoard, type KanbanCard } from "@/components/recruitment/KanbanBoard";
import { InterviewOutcome } from "@/components/recruitment/InterviewOutcome";
import { CopyLinkButton, StageSelect } from "@/components/recruitment/widgets";
import { addCandidate, moveStage, saveJob } from "./actions";

export const metadata = { title: "Recruitment" };

type SP = Record<string, string | undefined>;
const DAY = 86_400_000;
const PAGE_SIZE = 25;
const daysSince = (d: Date) => Math.max(0, Math.floor((Date.now() - d.getTime()) / DAY));

export default async function RecruitmentPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireRecruiter();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const tab = ["jobs", "pipeline", "candidates", "interviews"].includes(sp.tab ?? "") ? sp.tab! : "jobs";
  const now = new Date();

  const [jobs, options, upcoming] = await Promise.all([
    db.jobOpening.findMany({ where: jobScope(s), orderBy: [{ createdAt: "desc" }], select: { id: true, title: true, status: true } }),
    admin ? loadJobOptions(s.companyId) : null,
    db.interview.count({
      where: { status: "SCHEDULED", scheduledAt: { gte: now }, OR: [{ candidate: candidateScope(s) }, ...(s.employeeId ? [{ interviewerId: s.employeeId, candidate: { companyId: s.companyId } }] : [])] },
    }),
  ]);
  const jobOptions: Option[] = jobs.map((j) => ({ id: j.id, label: j.status === "OPEN" ? j.title : `${j.title} (${humanize(j.status)})` }));
  const careersPath = `/careers/${s.company.slug}`;

  return (
    <>
      <PageHeader title="Recruitment" description={admin ? "Job openings, candidates and interviews in one hiring pipeline." : "Jobs you are hiring for and the interviews assigned to you."}
        actions={<>
          {jobs.length > 0 && (
            <Modal trigger={<Button variant="outline"><UserPlus className="h-4 w-4" />Add candidate</Button>} title="Add candidate" description="Enter a candidate who applied outside the careers page." size="lg">
              <ActionForm action={addCandidate} submitLabel="Add candidate"><CandidateFields jobs={jobOptions} defaultJobId={sp.job} currency={s.company.currency} /></ActionForm>
            </Modal>
          )}
          {admin && options && (
            <Modal trigger={<Button><Briefcase className="h-4 w-4" />New job</Button>} title="New job opening" size="xl">
              <ActionForm action={saveJob} submitLabel="Create job"><JobFields options={options} currency={s.company.currency} /></ActionForm>
            </Modal>
          )}
        </>} />

      <Card className="mb-5 flex flex-wrap items-center gap-3 px-4 py-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><Globe className="h-[18px] w-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-ink">Public careers page</div>
          <div className="truncate text-xs text-muted">{careersPath} — open jobs are listed here and candidates can apply without an account.</div>
        </div>
        <CopyLinkButton path={careersPath} />
        <a href={careersPath} target="_blank" rel="noreferrer" className={buttonClass("ghost", "sm")}><ExternalLink className="h-3.5 w-3.5" />Open</a>
      </Card>

      <Tabs base="/recruitment" active={tab} tabs={[
        { key: "jobs", label: "Jobs" }, { key: "pipeline", label: "Pipeline" }, { key: "candidates", label: "Candidates" }, { key: "interviews", label: "Interviews", count: upcoming },
      ]} />

      {tab === "jobs" && <JobsTab s={s} sp={sp} admin={admin} options={options} />}
      {tab === "pipeline" && <PipelineTab s={s} sp={sp} jobOptions={jobOptions} />}
      {tab === "candidates" && <CandidatesTab s={s} sp={sp} jobOptions={jobOptions} />}
      {tab === "interviews" && <InterviewsTab s={s} admin={admin} />}
    </>
  );
}

// ───────────────────────────── Jobs ─────────────────────────────

async function JobsTab({ s, sp, admin, options }: { s: Session; sp: SP; admin: boolean; options: JobOptions | null }) {
  const status = (JOB_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as JobStatus) : undefined;
  const [jobs, counts] = await Promise.all([
    db.jobOpening.findMany({
      where: { ...jobScope(s), ...(status ? { status } : {}) }, orderBy: [{ createdAt: "desc" }],
      include: { department: { select: { name: true } }, branch: { select: { name: true, city: true } }, hiringManager: { select: { firstName: true, lastName: true } } },
    }),
    db.candidate.groupBy({ by: ["jobId", "stage"], where: candidateScope(s), _count: { _all: true } }),
  ]);
  const countOf = (jobId: string, stage: Stage) => counts.find((c) => c.jobId === jobId && c.stage === stage)?._count._all ?? 0;
  return (
    <>
      <FilterBar>
        <input type="hidden" name="tab" value="jobs" />
        <AutoSubmitSelect name="status" defaultValue={status ?? ""} aria-label="Status">
          <option value="">All statuses</option>
          {JOB_STATUSES.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}
        </AutoSubmitSelect>
      </FilterBar>
      {jobs.length === 0 ? (
        <Card><EmptyState icon={<Briefcase />} title={status ? `No ${humanize(status).toLowerCase()} jobs` : "No job openings yet"}
          description={admin ? "Create your first job opening, publish it and share the careers page link." : "Jobs appear here when you are set as their hiring manager."} /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {jobs.map((j) => {
            const total = STAGES.reduce((a, st) => a + countOf(j.id, st), 0);
            const hired = countOf(j.id, "HIRED");
            const since = j.publishedAt ?? j.createdAt;
            return (
              <Card key={j.id} className="flex flex-col p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/recruitment/jobs/${j.id}`} className="block truncate text-[15px] font-semibold text-ink hover:text-brand-700">{j.title}</Link>
                    <div className="mt-0.5 truncate text-xs text-muted">
                      {[j.department?.name, EMPLOYMENT_LABEL[j.employmentType], WORK_MODE_LABEL[j.workMode] ?? humanize(j.workMode)].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <StatusBadge status={j.status} />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                  {j.branch && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{j.branch.city || j.branch.name}</span>}
                  <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" />{hired}/{j.openings} hired</span>
                  <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" />{j.status === "DRAFT" ? "Not published" : `${daysSince(since)}d open`}</span>
                </div>
                {j.closingDate && <div className="mt-1 text-xs text-muted">Closes {fmtDate(j.closingDate)}</div>}
                {j.hiringManager && <div className="mt-1 text-xs text-muted">Hiring manager: {fullName(j.hiringManager)}</div>}
                <div className="mt-3 grid grid-cols-6 gap-1 rounded-lg bg-canvas p-2 text-center">
                  {STAGES.map((st) => (
                    <Link key={st} href={`/recruitment?tab=candidates&job=${j.id}&stage=${st}`} className="rounded-md px-0.5 py-1 hover:bg-white" title={`${STAGE_LABEL[st]} candidates`}>
                      <div className="text-sm font-semibold tabular-nums text-ink">{countOf(j.id, st)}</div>
                      <div className="truncate text-[10px] text-muted">{STAGE_LABEL[st]}</div>
                    </Link>
                  ))}
                </div>
                <div className="mt-3 flex flex-1 flex-wrap items-end justify-between gap-2 border-t border-line pt-3">
                  <Link href={`/recruitment?tab=pipeline&job=${j.id}`} className="text-[13px] font-medium text-brand-700 hover:underline">{total} applicant{total === 1 ? "" : "s"} →</Link>
                  {admin && options && <JobActions job={j} candidateCount={total} options={options} currency={s.company.currency} />}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

// ───────────────────────────── Pipeline ─────────────────────────────

async function PipelineTab({ s, sp, jobOptions }: { s: Session; sp: SP; jobOptions: Option[] }) {
  const jobId = jobOptions.some((j) => j.id === sp.job) ? sp.job : undefined;
  const rows = await db.candidate.findMany({
    where: { ...candidateScope(s), ...(jobId ? { jobId } : {}) }, orderBy: { createdAt: "desc" }, take: 600,
    select: { id: true, name: true, rating: true, stage: true, source: true, createdAt: true, job: { select: { title: true } } },
  });
  const cards: KanbanCard[] = rows.map((c) => ({ id: c.id, name: c.name, jobTitle: c.job.title, rating: c.rating, stage: c.stage, source: c.source, days: daysSince(c.createdAt) }));
  return (
    <>
      <FilterBar>
        <input type="hidden" name="tab" value="pipeline" />
        <AutoSubmitSelect name="job" defaultValue={jobId ?? ""} aria-label="Job">
          <option value="">All jobs</option>
          {jobOptions.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}
        </AutoSubmitSelect>
        <span className="pb-2 text-xs text-muted">Drag a card to another column, or use the menu on the card.</span>
      </FilterBar>
      {cards.length === 0 ? (
        <Card><EmptyState icon={<Users />} title="No candidates in the pipeline" description="Candidates appear here when they apply through the careers page or are added manually." /></Card>
      ) : <KanbanBoard cards={cards} action={moveStage} />}
    </>
  );
}

// ───────────────────────────── Candidates ─────────────────────────────

async function CandidatesTab({ s, sp, jobOptions }: { s: Session; sp: SP; jobOptions: Option[] }) {
  const q = (sp.q ?? "").trim();
  const jobId = jobOptions.some((j) => j.id === sp.job) ? sp.job : undefined;
  const stage = (STAGES as readonly string[]).includes(sp.stage ?? "") ? (sp.stage as CandidateStage) : undefined;
  const source = (SOURCES as readonly string[]).includes(sp.source ?? "") ? sp.source : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const where: Prisma.CandidateWhereInput = {
    ...candidateScope(s), ...(jobId ? { jobId } : {}), ...(stage ? { stage } : {}), ...(source ? { source } : {}),
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { currentCompany: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const [total, rows] = await Promise.all([
    db.candidate.count({ where }),
    db.candidate.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { job: { select: { id: true, title: true } } } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (p: number) => {
    const u = new URLSearchParams({ tab: "candidates" });
    if (q) u.set("q", q); if (jobId) u.set("job", jobId); if (stage) u.set("stage", stage); if (source) u.set("source", source);
    u.set("page", String(p));
    return `/recruitment?${u}`;
  };
  const filtered = Boolean(q || jobId || stage || source);
  return (
    <>
      <FilterBar>
        <input type="hidden" name="tab" value="candidates" />
        <Input name="q" defaultValue={q} placeholder="Search name, e-mail, phone…" className="w-full sm:w-64" />
        <AutoSubmitSelect name="job" defaultValue={jobId ?? ""} aria-label="Job"><option value="">All jobs</option>{jobOptions.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</AutoSubmitSelect>
        <AutoSubmitSelect name="stage" defaultValue={stage ?? ""} aria-label="Stage"><option value="">All stages</option>{STAGES.map((x) => <option key={x} value={x}>{STAGE_LABEL[x]}</option>)}</AutoSubmitSelect>
        <AutoSubmitSelect name="source" defaultValue={source ?? ""} aria-label="Source"><option value="">All sources</option>{SOURCES.map((x) => <option key={x} value={x}>{SOURCE_LABEL[x]}</option>)}</AutoSubmitSelect>
        <Button type="submit" variant="outline">Search</Button>
        {filtered && <Link href="/recruitment?tab=candidates" className={buttonClass("ghost")}>Clear</Link>}
      </FilterBar>
      <Section padded={false}>
        {rows.length === 0 ? (
          <EmptyState icon={<Users />} title={filtered ? "No candidates match these filters" : "No candidates yet"} description={filtered ? "Try a different search or clear the filters." : "Share your careers page or add a candidate manually."} />
        ) : (
          <>
            <Table>
              <THead><TR><TH>Candidate</TH><TH>Job</TH><TH>Stage</TH><TH>Rating</TH><TH>Source</TH><TH>Applied</TH><TH>Resume</TH></TR></THead>
              <TBody>
                {rows.map((c) => (
                  <TR key={c.id}>
                    <TD>
                      <Link href={`/recruitment/candidates/${c.id}`} className="font-medium text-ink hover:text-brand-700">{c.name}</Link>
                      <div className="text-xs text-muted">{c.email}{c.phone ? ` · ${c.phone}` : ""}</div>
                    </TD>
                    <TD><Link href={`/recruitment/jobs/${c.job.id}`} className="hover:text-brand-700">{c.job.title}</Link></TD>
                    <TD><StageSelect candidateId={c.id} stage={c.stage} action={moveStage} /></TD>
                    <TD><Stars value={c.rating} /></TD>
                    <TD><Badge>{SOURCE_LABEL[c.source] ?? humanize(c.source)}</Badge></TD>
                    <TD className="whitespace-nowrap text-muted">{fmtDate(dayOf(c.createdAt, s.company.timezone))}</TD>
                    <TD>{c.resumeFileId ? <a href={fileUrl(c.resumeFileId)!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-700 hover:underline"><FileText className="h-3.5 w-3.5" />View</a> : <span className="text-muted">—</span>}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[13px] text-muted">
              <span>{total} candidate{total === 1 ? "" : "s"}{pages > 1 ? ` · page ${page} of ${pages}` : ""}</span>
              {pages > 1 && (
                <span className="flex gap-2">
                  {page > 1 && <Link href={link(page - 1)} className={buttonClass("outline", "sm")}>Previous</Link>}
                  {page < pages && <Link href={link(page + 1)} className={buttonClass("outline", "sm")}>Next</Link>}
                </span>
              )}
            </div>
          </>
        )}
      </Section>
    </>
  );
}

// ───────────────────────────── Interviews ─────────────────────────────

async function InterviewsTab({ s, admin }: { s: Session; admin: boolean }) {
  const scope: Prisma.InterviewWhereInput = { OR: [{ candidate: candidateScope(s) }, ...(s.employeeId ? [{ interviewerId: s.employeeId, candidate: { companyId: s.companyId } }] : [])] };
  const include = { candidate: { select: { id: true, name: true, job: { select: { id: true, title: true } } } }, interviewer: { select: { firstName: true, lastName: true } } } satisfies Prisma.InterviewInclude;
  const now = new Date();
  const [upcoming, past] = await Promise.all([
    db.interview.findMany({ where: { ...scope, status: "SCHEDULED", scheduledAt: { gte: now } }, orderBy: { scheduledAt: "asc" }, include }),
    db.interview.findMany({ where: { ...scope, NOT: { status: "SCHEDULED", scheduledAt: { gte: now } } }, orderBy: { scheduledAt: "desc" }, take: 60, include }),
  ]);
  const tz = s.company.timezone;
  const table = (rows: typeof upcoming, isPast: boolean) => (
    <Table>
      <THead><TR><TH>When</TH><TH>Candidate</TH><TH>Job</TH><TH>Interviewer</TH><TH>Mode</TH><TH>Status</TH><TH /></TR></THead>
      <TBody>
        {rows.map((iv) => {
          const mine = admin || (s.employeeId != null && iv.interviewerId === s.employeeId);
          const awaiting = isPast && iv.status === "SCHEDULED";
          return (
            <TR key={iv.id}>
              <TD className="whitespace-nowrap">
                <div className="font-medium text-ink">{fmtDateTime(iv.scheduledAt, tz)}</div>
                <div className="text-xs text-muted">{iv.title} · {iv.durationMin} min</div>
              </TD>
              <TD><Link href={`/recruitment/candidates/${iv.candidate.id}`} className="font-medium text-ink hover:text-brand-700">{iv.candidate.name}</Link></TD>
              <TD>{iv.candidate.job.title}</TD>
              <TD>{iv.interviewer ? fullName(iv.interviewer) : <span className="text-muted">Unassigned</span>}</TD>
              <TD>
                <div>{INTERVIEW_MODE_LABEL[iv.mode] ?? humanize(iv.mode)}</div>
                {iv.location && <div className="max-w-[220px] truncate text-xs text-muted" title={iv.location}>{iv.location}</div>}
              </TD>
              <TD>
                {awaiting ? <Badge tone="amber">Awaiting feedback</Badge> : <StatusBadge status={iv.status} />}
                {iv.rating ? <div className="mt-1"><Stars value={iv.rating} size={12} /></div> : null}
              </TD>
              <TD className="text-right">{mine && <InterviewOutcome interviewId={iv.id} title={iv.title} candidateName={iv.candidate.name} status={iv.status} rating={iv.rating} feedback={iv.feedback} />}</TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
  return (
    <div className="space-y-5">
      <Section title="Upcoming interviews" description={`Times are shown in ${tz}`} padded={false}>
        {upcoming.length === 0 ? <EmptyState icon={<CalendarClock />} title="No upcoming interviews" description="Schedule an interview from a candidate's profile." /> : table(upcoming, false)}
      </Section>
      <Section title="Past interviews" padded={false}>
        {past.length === 0 ? <EmptyState title="No past interviews" /> : table(past, true)}
      </Section>
    </div>
  );
}
