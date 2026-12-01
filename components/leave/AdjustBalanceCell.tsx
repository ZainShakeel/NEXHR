"use client";
import { Field, FormGrid, Input, Textarea } from "@/components/ui";
import { ActionForm, Modal } from "@/components/ui/client";
import { adjustLeaveBalance } from "@/app/(app)/leave/actions";

/**
 * One cell of the admin balance matrix: shows "available (used)" and opens the Adjust dialog.
 * A client component taking plain numbers so the matrix page stays light (the form is only built when opened).
 */
export function AdjustBalanceCell({ employeeId, leaveTypeId, year, yearLabel, employeeName, typeName, isPaid, balance }: {
  employeeId: string; leaveTypeId: string; year: number; yearLabel: string; employeeName: string; typeName: string; isPaid: boolean;
  balance: { allocated: number; extra: number; used: number; available: number } | null;
}) {
  const b = balance ?? { allocated: 0, extra: 0, used: 0, available: 0 };
  return (
    <Modal
      size="sm" title={`Adjust ${typeName}`} description={`${employeeName} - leave year ${yearLabel}`}
      trigger={
        <button type="button" title={`Adjust ${typeName} for ${employeeName}`} className="rounded-md px-2 py-1 tabular-nums hover:bg-brand-50">
          {balance ? (
            <>
              <span className={isPaid && b.available < 0 ? "font-semibold text-red-600" : "font-semibold text-ink"}>{isPaid ? b.available : "-"}</span>
              <span className="ml-1 text-xs text-muted">({b.used})</span>
            </>
          ) : <span className="text-muted">-</span>}
        </button>
      }
    >
      <ActionForm action={adjustLeaveBalance} submitLabel="Apply adjustment">
        <input type="hidden" name="employeeId" value={employeeId} />
        <input type="hidden" name="leaveTypeId" value={leaveTypeId} />
        <input type="hidden" name="year" value={year} />
        <div className="grid grid-cols-4 gap-2 rounded-lg bg-canvas/70 p-3 text-center text-xs text-muted">
          <div><div className="text-sm font-semibold text-ink tabular-nums">{b.allocated}</div>Allocated</div>
          <div><div className="text-sm font-semibold text-ink tabular-nums">{b.extra}</div>Carried + adj.</div>
          <div><div className="text-sm font-semibold text-ink tabular-nums">{b.used}</div>Used</div>
          <div><div className="text-sm font-semibold text-ink tabular-nums">{isPaid ? b.available : "-"}</div>Available</div>
        </div>
        <FormGrid cols={1}>
          <Field label="Days to add" required hint="Use a negative number to deduct, e.g. -1.5. Steps of half a day.">
            <Input name="delta" type="number" step="0.5" required placeholder="e.g. 2" />
          </Field>
          <Field label="Reason" required>
            <Textarea name="reason" required maxLength={300} rows={2} placeholder="e.g. Compensatory leave for weekend work" />
          </Field>
        </FormGrid>
      </ActionForm>
    </Modal>
  );
}
