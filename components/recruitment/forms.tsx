/** Server-safe form field groups and display helpers for recruitment. Wrap them in <ActionForm>. */
import { Star } from "lucide-react";
import { ymd } from "@/lib/dates";
import { cn } from "@/lib/format";
import { Checkbox, Field, FormGrid, Input, Select, Textarea } from "@/components/ui";
import { EMPLOYMENT_LABEL, EMPLOYMENT_TYPES, SOURCE_LABEL, SOURCES, WORK_MODE_LABEL, WORK_MODES } from "@/lib/recruitment/constants";

export type Option = { id: string; label: string };
export interface JobOptions { departments: Option[]; designations: Option[]; branches: Option[]; employees: Option[] }

export interface JobValues {
  id: string; title: string; departmentId: string | null; designationId: string | null; branchId: string | null; employmentType: string; workMode: string;
  openings: number; description: string; requirements: string | null; salaryMin: number | null; salaryMax: number | null; showSalary: boolean;
  hiringManagerId: string | null; closingDate: Date | null;
}

function Options({ items, placeholder }: { items: Option[]; placeholder: string }) {
  return (<><option value="">{placeholder}</option>{items.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</>);
}

export function JobFields({ job, options, currency }: { job?: JobValues; options: JobOptions; currency: string }) {
  return (
    <>
      {job && <input type="hidden" name="id" value={job.id} />}
      <Field label="Job title" required><Input name="title" required maxLength={120} defaultValue={job?.title} placeholder="e.g. Senior Software Engineer" /></Field>
      <FormGrid cols={3}>
        <Field label="Department"><Select name="departmentId" defaultValue={job?.departmentId ?? ""}><Options items={options.departments} placeholder="Not set" /></Select></Field>
        <Field label="Designation"><Select name="designationId" defaultValue={job?.designationId ?? ""}><Options items={options.designations} placeholder="Not set" /></Select></Field>
        <Field label="Branch / location"><Select name="branchId" defaultValue={job?.branchId ?? ""}><Options items={options.branches} placeholder="Not set" /></Select></Field>
        <Field label="Employment type">
          <Select name="employmentType" defaultValue={job?.employmentType ?? "FULL_TIME"}>{EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{EMPLOYMENT_LABEL[t]}</option>)}</Select>
        </Field>
        <Field label="Work mode">
          <Select name="workMode" defaultValue={job?.workMode ?? "ONSITE"}>{WORK_MODES.map((t) => <option key={t} value={t}>{WORK_MODE_LABEL[t]}</option>)}</Select>
        </Field>
        <Field label="Openings" required><Input name="openings" type="number" min={1} max={500} step={1} required defaultValue={job?.openings ?? 1} /></Field>
      </FormGrid>
      <Field label="Description" required hint="Shown on the public careers page. Use blank lines to separate paragraphs.">
        <Textarea name="description" rows={6} required defaultValue={job?.description} placeholder="About the role, responsibilities, what success looks like…" />
      </Field>
      <Field label="Requirements" hint="One requirement per line is shown as a bullet list.">
        <Textarea name="requirements" rows={5} defaultValue={job?.requirements ?? ""} placeholder={"3+ years of experience in …\nStrong communication skills"} />
      </Field>
      <FormGrid cols={3}>
        <Field label={`Salary from (${currency} / month)`}><Input name="salaryMin" type="number" min={0} step="any" defaultValue={job?.salaryMin ?? ""} /></Field>
        <Field label={`Salary to (${currency} / month)`}><Input name="salaryMax" type="number" min={0} step="any" defaultValue={job?.salaryMax ?? ""} /></Field>
        <Field label="Closing date" hint="Hidden from the careers page afterwards"><Input name="closingDate" type="date" defaultValue={ymd(job?.closingDate)} /></Field>
      </FormGrid>
      <FormGrid cols={2}>
        <Field label="Hiring manager" hint="Sees this job and its candidates">
          <Select name="hiringManagerId" defaultValue={job?.hiringManagerId ?? ""}><Options items={options.employees} placeholder="No hiring manager" /></Select>
        </Field>
        <div className="flex flex-col justify-center gap-2 pt-1">
          <Checkbox name="showSalary" defaultChecked={job?.showSalary ?? false} label="Show salary range on the careers page" />
          {!job && <Checkbox name="intent" value="publish" label="Publish immediately (otherwise saved as a draft)" />}
        </div>
      </FormGrid>
    </>
  );
}

export function CandidateFields({ jobs, defaultJobId, currency }: { jobs: Option[]; defaultJobId?: string; currency: string }) {
  return (
    <>
      <Field label="Job" required>
        <Select name="jobId" required defaultValue={defaultJobId ?? ""}><Options items={jobs} placeholder="Select a job…" /></Select>
      </Field>
      <FormGrid cols={2}>
        <Field label="Full name" required><Input name="name" required maxLength={120} /></Field>
        <Field label="E-mail" required><Input name="email" type="email" required maxLength={160} /></Field>
        <Field label="Phone"><Input name="phone" maxLength={40} /></Field>
        <Field label="Source">
          <Select name="source" defaultValue="REFERRAL">{SOURCES.map((x) => <option key={x} value={x}>{SOURCE_LABEL[x]}</option>)}</Select>
        </Field>
        <Field label="Current company"><Input name="currentCompany" maxLength={120} /></Field>
        <Field label="Notice period (days)"><Input name="noticePeriodDays" type="number" min={0} step={1} /></Field>
        <Field label={`Current salary (${currency})`}><Input name="currentSalary" type="number" min={0} step="any" /></Field>
        <Field label={`Expected salary (${currency})`}><Input name="expectedSalary" type="number" min={0} step="any" /></Field>
      </FormGrid>
      <Field label="Resume" hint="PDF or Word document, up to 5 MB"><Input name="resume" type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" /></Field>
      <Field label="Notes / cover letter"><Textarea name="coverLetter" rows={3} /></Field>
    </>
  );
}

/** Read-only star rating. */
export function Stars({ value, size = 14 }: { value: number | null | undefined; size?: number }) {
  if (!value) return <span className="text-xs text-muted">Not rated</span>;
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`Rated ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} style={{ width: size, height: size }} className={cn(n <= value ? "fill-amber-400 text-amber-400" : "text-slate-200")} />)}
    </span>
  );
}
