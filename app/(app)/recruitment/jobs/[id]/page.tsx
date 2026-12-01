import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, UserPlus, Users } from "lucide-react";
import { db } from "@/lib/db";
import { isAdmin } from "@/lib/permissions";
import { dayOf, fmtDate, fmtDateTime } from "@/lib/dates";
import { cn, fullName, humanize } from "@/lib/format";
import {
  EMPLOYMENT_LABEL, jobScope, loadJobOptions, requireRecruiter, salaryRange, SOURCE_LABEL, STAGE_DOT, STAGE_LABEL, STAGES, WORK_MODE_LABEL,
} from "@/lib/recruitment";
import { Button, buttonClass, DL, EmptyState, PageHeader, Section, StatCard, StatusBadge } from "@/components/ui";
import { ActionForm, Modal } from "@/components/ui/client";
import { CandidateFields, Stars } from "@/components/recruitment/forms";
import { JobActions } from "@/components/recruitment/JobActions";
import { CopyLinkButton, StageSelect } from "@/components/recruitment/widgets";
import { addCandidate, moveStage } from "../../actions";

export const metadata = { title: "Job opening" };
const DAY = 86_400_000;

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRecruiter();
  const { id } = await params;
  const admin = isAdmin(s);
  const job = await db.jobOpening.findFirst({
    where: { id, ...jobScope(s) },
    include: {
      department: { select: { name: true } }, designation: { select: { title: true } }, branch: { select: { name: true, city: true } },
      hiringManager: { select: { firstName: true, lastName: true } },
      candidates: { orderBy: { createdAt: "desc" }, select: { id: true, name: true, email: true, stage: true, rating: true, source: true, createdAt: true } },
    },
  });
  if (!job) notFound();
  const options = admin ? await loadJobOptions(s.companyId) : null;
  const tz = s.company.timezone;
  const cur = s.company.currency;
  const interviews = await db.interview.count({ where: { candidate: { jobId: job.id }, status: "SCHEDULED", scheduledAt: { gte: new Date() } } });
  const by = (st: string) => job.candidates.filter((c) => c.stage === st);
  const hired = by("HIRED").length;
  const active = job.candidates.filter((c) => !["HIRED", "REJECTED"].includes(c.stage)).length;
  const since = job.publishedAt ?? job.createdAt;
  const daysOpen = Math.max(0, Math.floor((Date.now() - since.getTime()) / DAY));
  const publicPath = `/careers/${s.company.slug}/${job.id}`;
  const requirements = (job.requirements ?? "").split(/\r?\n/).map((l) => l.replace(/^[-*•]\s*/, "").trim()).filter(Boolean);

  return (
    <>
      <PageHeader back={{ href: "/recruitment", label: "Recruitment" }}
        title={<span className="flex flex-wrap items-center gap-2.5">{job.title}<StatusBadge status={job.status} /></span>}
        description={[job.department?.name, job.branch ? job.branch.city || job.branch.name : null, EMPLOYMENT_LABEL[job.employmentType], WORK_MODE_LABEL[job.workMode] ?? humanize(job.workMode)].filter(Boolean).join(" · ")}
        actions={<>
          <Modal trigger={<Button variant="outline"><UserPlus className="h-4 w-4" />Add candidate</Button>} title="Add candidate" size="lg">
            <ActionForm action={addCandidate} submitLabel="Add candidate"><CandidateFields jobs={[{ id: job.id, label: job.title }]} defaultJobId={job.id} currency={cur} /></ActionForm>
          </Modal>
          {admin && options && <JobActions job={job} candidateCount={job.candidates.length} options={options} currency={cur} showDelete={false} />}
        </>} />

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Applicants" value={job.candidates.length} hint={`${active} in progress`} icon={<Users />} />
        <StatCard label="Hired" value={`${hired} / ${job.openings}`} hint={hired >= job.openings ? "All openings filled" : `${job.openings - hired} still open`} tone="green" />
        <StatCard label="Upcoming interviews" value={interviews} tone="blue" />
        <StatCard label={job.status === "DRAFT" ? "Status" : "Days open"} value={job.status === "DRAFT" ? "Draft" : daysOpen} hint={job.publishedAt ? `Published ${fmtDate(dayOf(job.publishedAt, tz))}` : "Not published yet"} tone="amber" />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-5">
          <Section title="Candidates by stage" padded={false}
            actions={<Link href={`/recruitment?tab=pipeline&job=${job.id}`} className={buttonClass("outline", "sm")}>Open pipeline board</Link>}>
            {job.candidates.length === 0 ? (
              <EmptyState icon={<Users />} title="No candidates yet" description={job.status === "OPEN" ? "Share the public link to start receiving applications." : "Publish the job to start receiving applications."} />
            ) : (
              <div className="divide-y divide-line">
                {STAGES.map((st) => {
                  const list = by(st);
                  if (list.length === 0) return null;
                  return (
                    <details key={st} open={st !== "REJECTED"} className="group">
                      <summary className="flex items-center gap-2 px-5 py-3 text-[13px] font-semibold text-ink hover:bg-canvas/50">
                        <span className={cn("h-2 w-2 rounded-full", STAGE_DOT[st])} />{STAGE_LABEL[st]}
                        <span className="rounded-full bg-canvas px-2 text-xs font-medium leading-5 text-muted">{list.length}</span>
                      </summary>
                      <ul className="divide-y divide-line border-t border-line">
                        {list.map((c) => (
                          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5">
                            <div className="min-w-0">
                              <Link href={`/recruitment/candidates/${c.id}`} className="block truncate font-medium text-ink hover:text-brand-700">{c.name}</Link>
                              <div className="truncate text-xs text-muted">{c.email} · {SOURCE_LABEL[c.source] ?? humanize(c.source)} · applied {fmtDate(dayOf(c.createdAt, tz))}</div>
                            </div>
                            <div className="flex items-center gap-3"><Stars value={c.rating} /><StageSelect candidateId={c.id} stage={c.stage} action={moveStage} /></div>
                          </li>
                        ))}
                      </ul>
                    </details>
                  );
                })}
              </div>
            )}
          </Section>

          <Section title="Description">
            <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{job.description}</p>
            {requirements.length > 0 && (
              <>
                <h3 className="mb-2 mt-5 text-[13px] font-semibold text-ink">Requirements</h3>
                <ul className="list-disc space-y-1 pl-5 text-sm text-ink">{requirements.map((r, i) => <li key={i}>{r}</li>)}</ul>
              </>
            )}
          </Section>
        </div>

        <div className="space-y-5">
          <Section title="Details">
            <DL cols={1} items={[
              { label: "Department", value: job.department?.name },
              { label: "Designation", value: job.designation?.title },
              { label: "Location", value: job.branch ? [job.branch.name, job.branch.city].filter(Boolean).join(", ") : null },
              { label: "Employment type", value: EMPLOYMENT_LABEL[job.employmentType] },
              { label: "Work mode", value: WORK_MODE_LABEL[job.workMode] ?? humanize(job.workMode) },
              { label: "Openings", value: job.openings },
              { label: "Salary range", value: salaryRange(job.salaryMin, job.salaryMax, cur) ? `${salaryRange(job.salaryMin, job.salaryMax, cur)}${job.showSalary ? " (shown publicly)" : " (hidden publicly)"}` : null },
              { label: "Hiring manager", value: job.hiringManager ? fullName(job.hiringManager) : null },
              { label: "Closing date", value: job.closingDate ? fmtDate(job.closingDate) : null },
              { label: "Created", value: fmtDateTime(job.createdAt, tz) },
            ]} />
          </Section>
          <Section title="Public link">
            {job.status === "OPEN" ? (
              <div className="space-y-3">
                <p className="break-all rounded-lg bg-canvas px-3 py-2 text-xs text-muted">{publicPath}</p>
                <div className="flex flex-wrap gap-2">
                  <CopyLinkButton path={publicPath} />
                  <a href={publicPath} target="_blank" rel="noreferrer" className={buttonClass("ghost", "sm")}><ExternalLink className="h-3.5 w-3.5" />Preview</a>
                </div>
              </div>
            ) : <p className="text-sm text-muted">This job is not visible on the careers page while it is {humanize(job.status).toLowerCase()}.</p>}
          </Section>
        </div>
      </div>
    </>
  );
}
