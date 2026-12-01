/** "Record outcome" modal for an interview (server-safe wrapper around ActionForm). */
import { Button, Field, Select, Textarea } from "@/components/ui";
import { ActionForm, Modal } from "@/components/ui/client";
import { recordInterview } from "@/app/(app)/recruitment/actions";
import { RatingField } from "./widgets";

export function InterviewOutcome({ interviewId, title, candidateName, status, rating, feedback }: {
  interviewId: string; title: string; candidateName: string; status: string; rating: number | null; feedback: string | null;
}) {
  const recorded = status !== "SCHEDULED";
  return (
    <Modal trigger={<Button variant={recorded ? "ghost" : "secondary"} size="sm">{recorded ? "Edit outcome" : "Record outcome"}</Button>} title="Interview outcome" description={`${title} — ${candidateName}`}>
      <ActionForm action={recordInterview} submitLabel="Save outcome">
        <input type="hidden" name="interviewId" value={interviewId} />
        <Field label="Outcome" required>
          <Select name="status" defaultValue={recorded ? status : "COMPLETED"}>
            <option value="COMPLETED">Completed</option>
            <option value="NO_SHOW">Candidate did not show up</option>
            <option value="CANCELLED">Cancelled</option>
          </Select>
        </Field>
        <Field label="Rating" hint="Required for a completed interview"><RatingField name="rating" defaultValue={rating ?? 0} /></Field>
        <Field label="Feedback"><Textarea name="feedback" rows={4} defaultValue={feedback ?? ""} placeholder="Strengths, concerns, recommendation…" /></Field>
      </ActionForm>
    </Modal>
  );
}
