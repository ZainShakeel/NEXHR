/** Server-safe building blocks for onboarding / offboarding task lists. */
import { Check, CircleDashed, Pencil, SkipForward, Trash2, Undo2 } from "lucide-react";
import { fmtDate, ymd } from "@/lib/dates";
import { cn, fullName } from "@/lib/format";
import { Badge, Button, Field, FormGrid, Input, Select, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { addTask, applyChecklistToEmployee, deleteTask, reassignTask, setTaskStatus } from "@/app/(app)/onboarding/actions";

export type Option = { id: string; label: string };
export interface TaskRow {
  id: string; title: string; description: string | null; type: string; status: string; assigneeRole: string; assigneeId: string | null;
  assignee: { firstName: string; lastName: string } | null; dueDate: Date | null; completedAt: Date | null; completedByName: string | null;
}

export function assigneeLabel(t: Pick<TaskRow, "assignee" | "assigneeRole">) {
  if (t.assignee) return fullName(t.assignee);
  return t.assigneeRole === "MANAGER" ? "HR team (no manager set)" : "HR team";
}

/** "Assign to" select: role shortcuts plus any specific employee. Value: HR | MANAGER | EMPLOYEE | emp:<id>. */
export function AssignSelect({ employees, defaultValue = "HR" }: { employees: Option[]; defaultValue?: string }) {
  return (
    <Select name="assign" defaultValue={defaultValue}>
      <optgroup label="By role">
        <option value="HR">HR team</option>
        <option value="MANAGER">The employee&apos;s manager</option>
        <option value="EMPLOYEE">The employee</option>
      </optgroup>
      <optgroup label="Specific person">
        {employees.map((e) => <option key={e.id} value={`emp:${e.id}`}>{e.label}</option>)}
      </optgroup>
    </Select>
  );
}

export function AddTaskModal({ type, employee, subjects, employees, trigger }: {
  type: "ONBOARDING" | "OFFBOARDING"; employee?: Option; subjects?: Option[]; employees: Option[]; trigger: React.ReactNode;
}) {
  return (
    <Modal trigger={trigger} title={`Add ${type.toLowerCase()} task`} description={employee ? `For ${employee.label}` : undefined}>
      <ActionForm action={addTask} submitLabel="Add task">
        <input type="hidden" name="type" value={type} />
        {employee ? <input type="hidden" name="employeeId" value={employee.id} /> : (
          <Field label="Employee" required>
            <Select name="employeeId" required defaultValue=""><option value="" disabled>Select an employee…</option>{(subjects ?? []).map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</Select>
          </Field>
        )}
        <Field label="Title" required><Input name="title" required maxLength={200} placeholder="e.g. Issue parking card" /></Field>
        <Field label="Description"><Textarea name="description" rows={2} maxLength={1000} /></Field>
        <FormGrid cols={2}>
          <Field label="Assign to"><AssignSelect employees={employees} /></Field>
          <Field label="Due date"><Input name="dueDate" type="date" /></Field>
        </FormGrid>
      </ActionForm>
    </Modal>
  );
}

export function ApplyChecklistModal({ type, employee, subjects, templates, trigger }: {
  type: "ONBOARDING" | "OFFBOARDING"; employee?: Option; subjects?: Option[]; templates: (Option & { isDefault: boolean })[]; trigger: React.ReactNode;
}) {
  return (
    <Modal trigger={trigger} title="Apply checklist" description={employee ? `Adds every item of the checklist as a task for ${employee.label}.` : "Adds every item of the checklist as a task for the employee."}>
      {templates.length === 0 ? <p className="text-sm text-muted">There are no {type.toLowerCase()} checklists yet. Create one in Settings → Checklists.</p> : (
        <ActionForm action={applyChecklistToEmployee} submitLabel="Apply checklist">
          {employee ? <input type="hidden" name="employeeId" value={employee.id} /> : (
            <Field label="Employee" required>
              <Select name="employeeId" required defaultValue=""><option value="" disabled>Select an employee…</option>{(subjects ?? []).map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</Select>
            </Field>
          )}
          <Field label="Checklist" required hint={type === "ONBOARDING" ? "Due dates are counted from the joining date." : "Due dates are counted back from the last working day."}>
            <Select name="templateId" required defaultValue={templates.find((t) => t.isDefault)?.id ?? templates[0]!.id}>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.label}{t.isDefault ? " (default)" : ""}</option>)}
            </Select>
          </Field>
        </ActionForm>
      )}
    </Modal>
  );
}

/**
 * One task row. `canAct` shows Done/Skip (assignee, admin or managing manager); `manage` adds reassign/delete/reopen.
 */
export function TaskLine({ task, now, canAct, manage, employees, subjectLabel }: {
  task: TaskRow; now: Date; canAct: boolean; manage: boolean; employees?: Option[]; subjectLabel?: string;
}) {
  const pending = task.status === "PENDING";
  const overdue = pending && task.dueDate != null && task.dueDate < now;
  const dueToday = pending && task.dueDate != null && ymd(task.dueDate) === ymd(now);
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 py-3">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className={cn("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full", task.status === "DONE" ? "bg-emerald-100 text-emerald-700" : task.status === "SKIPPED" ? "bg-slate-100 text-slate-500" : overdue ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-600")}>
          {task.status === "DONE" ? <Check className="h-3 w-3" /> : task.status === "SKIPPED" ? <SkipForward className="h-3 w-3" /> : <CircleDashed className="h-3 w-3" />}
        </span>
        <div className="min-w-0">
          <div className={cn("text-sm font-medium", pending ? "text-ink" : "text-muted line-through")}>{task.title}</div>
          {task.description && <div className="text-[13px] text-muted">{task.description}</div>}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            {subjectLabel && <span>For {subjectLabel}</span>}
            <span>Assigned to {assigneeLabel(task)}</span>
            {pending && task.dueDate && (overdue ? <Badge tone="red">Overdue · due {fmtDate(task.dueDate)}</Badge> : dueToday ? <Badge tone="amber">Due today</Badge> : <span>Due {fmtDate(task.dueDate)}</span>)}
            {!pending && <span>{task.status === "DONE" ? "Completed" : "Skipped"}{task.completedByName ? ` by ${task.completedByName}` : ""}</span>}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {pending && canAct && <ActionButton action={setTaskStatus.bind(null, task.id, "DONE")} variant="secondary"><Check className="h-3.5 w-3.5" />Mark done</ActionButton>}
        {pending && canAct && <ActionButton action={setTaskStatus.bind(null, task.id, "SKIPPED")} variant="ghost" confirm="Skip this task? It will be marked as not required.">Skip</ActionButton>}
        {!pending && manage && <ActionButton action={setTaskStatus.bind(null, task.id, "PENDING")} variant="ghost" size="icon" title="Reopen task"><Undo2 className="h-4 w-4" /></ActionButton>}
        {pending && manage && employees && (
          <Modal trigger={<Button variant="ghost" size="icon" title="Reassign / change due date" aria-label="Reassign"><Pencil className="h-4 w-4" /></Button>} title="Reassign task" description={task.title}>
            <ActionForm action={reassignTask} submitLabel="Save" resetOnSuccess={false}>
              <input type="hidden" name="taskId" value={task.id} />
              <Field label="Assign to"><AssignSelect employees={employees} defaultValue={task.assigneeId ? `emp:${task.assigneeId}` : "HR"} /></Field>
              <Field label="Due date"><Input name="dueDate" type="date" defaultValue={ymd(task.dueDate)} /></Field>
            </ActionForm>
          </Modal>
        )}
        {manage && <ActionButton action={deleteTask.bind(null, task.id)} variant="ghost" size="icon" title="Delete task" confirm={`Delete the task "${task.title}"?`}><Trash2 className="h-4 w-4" /></ActionButton>}
      </div>
    </li>
  );
}
