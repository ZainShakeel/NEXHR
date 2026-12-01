"use client";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CalendarCheck, Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/action";
import { Checkbox, Field, FormGrid, Input, Select, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/ui/client";
import { fmtDays, type LeavePreview } from "@/lib/leave/format";

export interface LeaveTypeOption { id: string; name: string; isPaid: boolean; allowHalfDay: boolean; requiresAttachment: boolean; minNoticeDays: number }
type PreviewInput = { employeeId?: string; leaveTypeId: string; start: string; end: string; half: boolean };

/**
 * Apply-for-leave form. Shows a live working-day count and the remaining balance by asking the server
 * (weekends, holidays and every policy rule are evaluated there). With `employees` it is the admin
 * "apply on behalf" variant.
 */
export function ApplyLeaveForm({ action, preview, types, employees, today }: {
  action: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;
  preview: (input: PreviewInput) => Promise<ActionResult>;
  types: LeaveTypeOption[];
  employees?: { id: string; label: string }[];
  today: string;
}) {
  const onBehalf = !!employees;
  const [employeeId, setEmployeeId] = useState("");
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [half, setHalf] = useState(false);
  // Controlled so the text survives a failed submit (React resets uncontrolled fields after a form action).
  const [reason, setReason] = useState("");
  const [info, setInfo] = useState<LeavePreview | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  const type = types.find((t) => t.id === typeId);
  const isHalf = half && !!type?.allowHalfDay;
  const ready = !!typeId && !!start && (isHalf || !!end) && (!onBehalf || !!employeeId);

  useEffect(() => {
    const id = ++seq.current;
    if (!ready) { setInfo(null); setLoading(false); return; }
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const r = await preview({ employeeId: onBehalf ? employeeId : undefined, leaveTypeId: typeId, start, end: isHalf ? start : end, half: isHalf });
        if (id !== seq.current) return;
        setInfo(r.ok ? (r.data as LeavePreview) : { days: null, isPaid: true, available: null, pending: 0, error: r.error ?? "Could not check these dates." });
      } catch {
        if (id === seq.current) setInfo(null);
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [ready, preview, onBehalf, employeeId, typeId, start, end, isHalf]);

  if (types.length === 0) return <p className="text-sm text-muted">No leave types are available yet. Please ask HR to set up the leave policy.</p>;

  return (
    <ActionForm action={action} submitLabel={onBehalf ? "Save leave" : "Submit request"}>
      {onBehalf && (
        <Field label="Employee" required>
          <Select name="employeeId" required value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">Select an employee…</option>
            {employees!.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
          </Select>
        </Field>
      )}
      <Field label="Leave type" required hint={type && type.minNoticeDays > 0 && !onBehalf ? `Needs ${fmtDays(type.minNoticeDays)} notice.` : undefined}>
        <Select name="leaveTypeId" required value={typeId} onChange={(e) => setTypeId(e.target.value)}>
          {types.map((t) => <option key={t.id} value={t.id}>{t.name}{t.isPaid ? "" : " (unpaid)"}</option>)}
        </Select>
      </Field>
      <FormGrid cols={2}>
        <Field label={isHalf ? "Date" : "From"} required>
          <Input type="date" name="startDate" required value={start}
            onChange={(e) => { const v = e.target.value; setStart(v); if (!end || (v && end < v)) setEnd(v); }} />
        </Field>
        <Field label="To" required>
          <Input type="date" name="endDate" required={!isHalf} disabled={isHalf} min={start || undefined} value={isHalf ? start : end} onChange={(e) => setEnd(e.target.value)} />
        </Field>
      </FormGrid>
      {type?.allowHalfDay && <Checkbox name="isHalfDay" label="Half day only" checked={half} onChange={(e) => setHalf(e.target.checked)} />}

      <div aria-live="polite" className="rounded-lg border border-line bg-canvas/60 px-3 py-2.5 text-[13px]">
        {!ready ? <span className="text-muted">Choose {onBehalf && !employeeId ? "an employee, " : ""}a leave type and dates to see the day count.</span>
          : !info ? <span className="flex items-center gap-2 text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" />Checking dates…</span>
          : (
            <div className={loading ? "opacity-60" : undefined}>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                <span className="flex items-center gap-1.5 font-semibold text-ink">
                  <CalendarCheck className="h-4 w-4 text-brand-600" />
                  {info.days != null ? `${fmtDays(info.days)} of leave` : "Day count unavailable"}
                </span>
                {!info.isPaid ? <span className="text-muted">Unpaid - no balance limit</span>
                  : info.available != null && (
                    <span className="text-muted">
                      Available: <b className="font-semibold text-ink">{fmtDays(info.available)}</b>
                      {info.pending > 0 && <> · {fmtDays(info.pending)} awaiting approval</>}
                      {info.days != null && !info.error && <> · {fmtDays(Math.round((info.available - info.pending - info.days) * 100) / 100)} left after this</>}
                    </span>
                  )}
              </div>
              {info.days != null && <div className="mt-0.5 text-xs text-muted">Weekends and holidays are not counted.</div>}
              {info.error && <div className="mt-1.5 flex items-start gap-1.5 text-amber-700"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{info.error}</div>}
            </div>
          )}
      </div>

      <Field label="Reason" required>
        <Textarea name="reason" required maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={onBehalf ? "Why is this leave being recorded?" : "Briefly explain why you need this leave"} />
      </Field>
      <Field label={`Attachment${type?.requiresAttachment && !onBehalf ? "" : " (optional)"}`} required={!!type?.requiresAttachment && !onBehalf}
        hint={type?.requiresAttachment ? "A supporting document (e.g. medical certificate) is required for this leave type. Max 5 MB." : "Max 5 MB."}>
        <Input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx" required={!!type?.requiresAttachment && !onBehalf} />
      </Field>
      {onBehalf && <Checkbox name="autoApprove" defaultChecked label="Approve immediately (skip the approval step)" />}
    </ActionForm>
  );
}
