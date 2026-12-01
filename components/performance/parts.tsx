/** Server-safe building blocks shared by the Performance pages. */
import { CalendarDays, Pencil, Scale, Trash2 } from "lucide-react";
import { Button, Field, FormGrid, Input, Select, StatusBadge, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { fmtDate, ymd } from "@/lib/dates";
import { cn } from "@/lib/format";
import { RATING_LABELS } from "@/lib/performance";
import { cancelGoal, deleteGoal, reopenGoal, saveGoal } from "@/app/(app)/performance/actions";
import { GoalProgress } from "./GoalProgress";

export type GoalRow = {
  id: string; title: string; description: string | null; dueDate: Date | null; weight: number; progress: number; status: string; createdByName: string | null;
};

/** Fields of the goal form. Pass `employees` to show the "assign to" picker. */
export function GoalFields({ goal, employees }: { goal?: GoalRow; employees?: { id: string; name: string }[] }) {
  return (
    <>
      {goal && <input type="hidden" name="id" value={goal.id} />}
      {employees && (
        <Field label="Assign to" required>
          <Select name="employeeId" required defaultValue="">
            <option value="" disabled>Select a team member</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </Select>
        </Field>
      )}
      <Field label="Title" required><Input name="title" required maxLength={160} defaultValue={goal?.title} placeholder="e.g. Reduce ticket response time to under 4 hours" /></Field>
      <Field label="Description" hint="What does success look like? How will it be measured?">
        <Textarea name="description" rows={3} defaultValue={goal?.description ?? ""} />
      </Field>
      <FormGrid>
        <Field label="Due date"><Input type="date" name="dueDate" defaultValue={ymd(goal?.dueDate)} /></Field>
        <Field label="Weight" hint="1 (minor) to 10 (critical). Used for overall progress.">
          <Input type="number" name="weight" min={1} max={10} step={1} defaultValue={goal?.weight ?? 1} required />
        </Field>
      </FormGrid>
    </>
  );
}

/** One goal with its progress slider and actions. */
export function GoalCard({ goal, today, canEdit = true }: { goal: GoalRow; today: Date; canEdit?: boolean }) {
  const cancelled = goal.status === "CANCELLED";
  const overdue = !!goal.dueDate && goal.dueDate < today && goal.status !== "COMPLETED" && !cancelled;
  return (
    <div className={cn("px-5 py-4", cancelled && "opacity-70")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("font-medium text-ink", cancelled && "line-through")}>{goal.title}</span>
            <StatusBadge status={goal.status} />
            {overdue && <StatusBadge status="EXPIRED" label="Overdue" />}
          </div>
          {goal.description && <p className="mt-1 whitespace-pre-line text-[13px] text-muted">{goal.description}</p>}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            <span className={cn("inline-flex items-center gap-1", overdue && "font-medium text-red-600")}><CalendarDays className="h-3.5 w-3.5" />{goal.dueDate ? `Due ${fmtDate(goal.dueDate)}` : "No due date"}</span>
            <span className="inline-flex items-center gap-1"><Scale className="h-3.5 w-3.5" />Weight {goal.weight}</span>
            {goal.createdByName && <span>Set by {goal.createdByName}</span>}
          </div>
        </div>
        {canEdit && (
          <div className="flex shrink-0 items-center gap-1">
            <Modal trigger={<Button variant="ghost" size="icon" title="Edit goal" aria-label="Edit goal"><Pencil className="h-4 w-4" /></Button>} title="Edit goal">
              <ActionForm action={saveGoal} submitLabel="Save changes" resetOnSuccess={false}><GoalFields goal={goal} /></ActionForm>
            </Modal>
            {cancelled
              ? <ActionButton action={reopenGoal.bind(null, goal.id)} variant="ghost">Reopen</ActionButton>
              : goal.status !== "COMPLETED" && <ActionButton action={cancelGoal.bind(null, goal.id)} variant="ghost" confirm="Cancel this goal? It will no longer count towards overall progress.">Cancel</ActionButton>}
            <ActionButton action={deleteGoal.bind(null, goal.id)} variant="ghost" size="icon" title="Delete goal" confirm="Delete this goal permanently?"><Trash2 className="h-4 w-4" /></ActionButton>
          </div>
        )}
      </div>
      <div className="mt-3"><GoalProgress goalId={goal.id} progress={goal.progress} disabled={!canEdit || cancelled} /></div>
    </div>
  );
}

/** 1-5 rating picker for forms. */
export function RatingSelect({ name, defaultValue, required = true }: { name: string; defaultValue?: number | null; required?: boolean }) {
  return (
    <Select name={name} required={required} defaultValue={defaultValue ? String(defaultValue) : ""}>
      <option value="" disabled>Select rating</option>
      {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} — {RATING_LABELS[n]}</option>)}
    </Select>
  );
}

/** Five dots + number, e.g. for tables and read-only views. */
export function RatingDots({ value, showLabel }: { value: number | null | undefined; showLabel?: boolean }) {
  if (value == null) return <span className="text-muted">—</span>;
  const rounded = Math.round(value);
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className="inline-flex gap-0.5" aria-hidden>
        {[1, 2, 3, 4, 5].map((n) => <span key={n} className={cn("h-2 w-2 rounded-full", n <= rounded ? "bg-brand-500" : "bg-slate-200")} />)}
      </span>
      <span className="text-sm font-medium tabular-nums text-ink">{Number.isInteger(value) ? value : value.toFixed(1)}<span className="font-normal text-muted"> / 5</span></span>
      {showLabel && <span className="text-[13px] text-muted">{RATING_LABELS[rounded]}</span>}
    </span>
  );
}
