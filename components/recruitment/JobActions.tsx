/** Admin actions for a job opening: publish / hold / close / reopen / edit / delete. */
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { deleteJob, saveJob, setJobStatus } from "@/app/(app)/recruitment/actions";
import { JobFields, type JobOptions, type JobValues } from "./forms";

export function JobActions({ job, candidateCount, options, currency, showDelete = true }: { job: JobValues & { status: string }; candidateCount: number; options: JobOptions; currency: string; showDelete?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {job.status === "DRAFT" && <ActionButton action={setJobStatus.bind(null, job.id, "OPEN")} variant="primary">Publish</ActionButton>}
      {job.status === "OPEN" && <ActionButton action={setJobStatus.bind(null, job.id, "ON_HOLD")}>Hold</ActionButton>}
      {job.status === "ON_HOLD" && <ActionButton action={setJobStatus.bind(null, job.id, "OPEN")} variant="secondary">Resume</ActionButton>}
      {(job.status === "OPEN" || job.status === "ON_HOLD") && <ActionButton action={setJobStatus.bind(null, job.id, "CLOSED")} confirm={`Close "${job.title}"? It will be removed from the careers page.`}>Close</ActionButton>}
      {job.status === "CLOSED" && <ActionButton action={setJobStatus.bind(null, job.id, "OPEN")} variant="secondary">Reopen</ActionButton>}
      <Modal trigger={<Button variant="ghost" size="icon" title="Edit job" aria-label="Edit job"><Pencil className="h-4 w-4" /></Button>} title="Edit job" size="xl">
        <ActionForm action={saveJob} submitLabel="Save changes" resetOnSuccess={false}><JobFields job={job} options={options} currency={currency} /></ActionForm>
      </Modal>
      {showDelete && candidateCount === 0 && (
        <ActionButton action={deleteJob.bind(null, job.id)} confirm={`Delete "${job.title}"? This cannot be undone.`} variant="ghost" size="icon" title="Delete job"><Trash2 className="h-4 w-4" /></ActionButton>
      )}
    </div>
  );
}
