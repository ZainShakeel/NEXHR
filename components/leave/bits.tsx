/** Small server-safe presentational pieces shared by the leave pages. */
import Link from "next/link";
import type { ReactNode } from "react";
import { Paperclip } from "lucide-react";
import { buttonClass, Button, Field, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { fileUrl } from "@/lib/files";
import { cn } from "@/lib/format";
import { approveLeave, cancelLeaveRequest, rejectLeave } from "@/app/(app)/leave/actions";

/** Leave type name with its colour dot. */
export function TypeLabel({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />
      {name}
    </span>
  );
}

export function AttachmentLink({ fileId }: { fileId: string | null }) {
  const url = fileUrl(fileId);
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-700 hover:underline">
      <Paperclip className="h-3.5 w-3.5" />Attachment
    </a>
  );
}

/** Approve / Reject (with a note) / Cancel buttons for one request. */
export function DecisionButtons({ id, who, canDecide = true, canCancel = false }: { id: string; who: string; canDecide?: boolean; canCancel?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {canDecide && (
        <>
          <ActionButton action={approveLeave.bind(null, id)} variant="primary">Approve</ActionButton>
          <Modal trigger={<Button variant="outline" size="sm">Reject</Button>} title="Reject leave request" description={`${who} will be notified with your note.`} size="sm">
            <ActionForm action={rejectLeave.bind(null, id)} submitLabel="Reject request" submitVariant="danger">
              <Field label="Reason for rejecting" required>
                <Textarea name="note" required maxLength={500} placeholder="e.g. Team is short-staffed that week - please pick other dates" />
              </Field>
            </ActionForm>
          </Modal>
        </>
      )}
      {canCancel && <ActionButton action={cancelLeaveRequest.bind(null, id)} variant="ghost" confirm={`Cancel this leave for ${who}? Approved days are returned to the balance.`}>Cancel</ActionButton>}
    </div>
  );
}

/** Previous / next links that keep the current filters. */
export function Pagination({ base, params, page, total, pageSize }: { base: string; params: Record<string, string | undefined>; page: number; total: number; pageSize: number }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const href = (p: number) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v && k !== "page") q.set(k, v); });
    if (p > 1) q.set("page", String(p));
    return `${base}?${q}`;
  };
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[13px] text-muted">
      <span>Showing {from}-{to} of {total}</span>
      <div className="flex items-center gap-2">
        {page > 1 ? <Link href={href(page - 1)} className={buttonClass("outline", "sm")}>Previous</Link> : <span className={buttonClass("outline", "sm", "pointer-events-none opacity-50")}>Previous</span>}
        <span>Page {Math.min(page, pages)} of {pages}</span>
        {page < pages ? <Link href={href(page + 1)} className={buttonClass("outline", "sm")}>Next</Link> : <span className={buttonClass("outline", "sm", "pointer-events-none opacity-50")}>Next</span>}
      </div>
    </div>
  );
}

/** Label / value pair used inside balance cards. */
export function Mini({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className="text-sm font-semibold tabular-nums text-ink">{children}</div>
    </div>
  );
}
