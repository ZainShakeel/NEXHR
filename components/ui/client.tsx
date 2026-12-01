"use client";
/** Interactive UI primitives. Import from "@/components/ui/client". */
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, X, XCircle } from "lucide-react";
import type { ActionResult } from "@/lib/action";
import { cn } from "@/lib/format";
import { Button, buttonClass } from "./index";

// ── Toasts ──
type Toast = { id: number; text: string; ok: boolean };
const ToastCtx = createContext<(text: string, ok?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function Toaster({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, ok = true) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, ok }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ok ? 3500 : 6000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="no-print pointer-events-none fixed bottom-4 right-4 z-[100] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto flex items-start gap-2 rounded-lg border border-line bg-white px-3 py-2.5 text-sm shadow-lg">
            {t.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />}
            <span className="text-ink">{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ── Modal ──
const ModalCtx = createContext<() => void>(() => {});
/** Closes the enclosing <Modal> (no-op outside one). */
export const useCloseModal = () => useContext(ModalCtx);
/**
 * <Modal trigger={<Button>Add holiday</Button>} title="Add holiday"> …form… </Modal>
 * `trigger` is any element; clicking it opens the dialog. Content is only mounted while open.
 */
export function Modal({ trigger, title, description, size = "md", children }: { trigger: ReactNode; title: string; description?: string; size?: "sm" | "md" | "lg" | "xl"; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => { ref.current?.close(); setOpen(false); }, []);
  useEffect(() => { if (open && ref.current && !ref.current.open) ref.current.showModal(); }, [open]);
  return (
    <>
      <span className="contents" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}>{trigger}</span>
      {open && (
        <dialog ref={ref} onClose={() => setOpen(false)} onClick={(e) => { if (e.target === ref.current) close(); }}
          className={cn("w-[calc(100vw-2rem)] rounded-2xl border border-line bg-white p-0 text-ink shadow-2xl", size === "sm" && "max-w-sm", size === "md" && "max-w-lg", size === "lg" && "max-w-2xl", size === "xl" && "max-w-4xl")}>
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div>
              <h2 className="text-base font-semibold">{title}</h2>
              {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
            </div>
            <button type="button" onClick={close} aria-label="Close" className="rounded-md p-1 text-muted hover:bg-canvas hover:text-ink"><X className="h-4 w-4" /></button>
          </div>
          <div className="max-h-[75vh] overflow-y-auto px-5 py-4 text-left text-sm font-normal normal-case tracking-normal whitespace-normal">
            <ModalCtx.Provider value={close}>{children}</ModalCtx.Provider>
          </div>
        </dialog>
      )}
    </>
  );
}

// ── Forms bound to server actions ──
type FormAction = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;
/**
 * A <form> wired to a server action `(prev, formData) => Promise<ActionResult>`.
 * Shows the error inline, toasts the success message, refreshes the page data, and closes the enclosing Modal.
 *   <ActionForm action={createHoliday} submitLabel="Save"> <Field …/> </ActionForm>
 * Pass extra fixed values with <input type="hidden" name="id" value={id} /> or by binding: action={update.bind(null, id)}.
 */
export function ActionForm({ action, children, submitLabel = "Save", submitVariant = "primary", className, onDone, resetOnSuccess = true, hideSubmit, footer }: {
  action: FormAction; children: ReactNode; submitLabel?: string; submitVariant?: "primary" | "danger" | "secondary"; className?: string;
  onDone?: (r: ActionResult) => void; resetOnSuccess?: boolean; hideSubmit?: boolean; footer?: ReactNode;
}) {
  const router = useRouter();
  const toast = useToast();
  const close = useCloseModal();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  // Submitted by hand (not via <form action>) so React does not wipe the fields when the action returns an error.
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const r = await action(null, fd);
      if (!r) return; // the action redirected
      setState(r);
      if (r.ok) {
        if (r.message) toast(r.message);
        if (resetOnSuccess) formRef.current?.reset();
        router.refresh();
        onDone?.(r);
        close();
      }
    });
  };
  return (
    <form ref={formRef} onSubmit={onSubmit} className={cn("space-y-4", className)}>
      {children}
      {state && !state.ok && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{state.error}</div>}
      {!hideSubmit && (
        <div className="flex items-center justify-end gap-2 pt-1">
          {footer}
          <Button type="submit" variant={submitVariant} disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}{submitLabel}
          </Button>
        </div>
      )}
    </form>
  );
}

/**
 * One-click server action (approve, delete, mark paid …). `action` is a server action taking no arguments —
 * bind the arguments on the server:  <ActionButton action={approveLeave.bind(null, id)}>Approve</ActionButton>
 * `confirm` asks first. Toasts the result and refreshes the page.
 */
export function ActionButton({ action, children, confirm, variant = "outline", size = "sm", className, title, disabled, onDone }: {
  action: () => Promise<ActionResult>; children: ReactNode; confirm?: string; variant?: "primary" | "secondary" | "ghost" | "danger" | "outline";
  size?: "sm" | "md" | "icon"; className?: string; title?: string; disabled?: boolean; onDone?: (r: ActionResult) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const close = useCloseModal();
  const [pending, start] = useTransition();
  return (
    <button type="button" title={title} disabled={pending || disabled} className={buttonClass(variant, size, className)}
      onClick={(e) => {
        e.stopPropagation();
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          const r = await action();
          if (r.ok) { if (r.message) toast(r.message); router.refresh(); onDone?.(r); close(); }
          else toast(r.error ?? "Something went wrong", false);
        });
      }}>
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : children}
    </button>
  );
}

/** Submits the enclosing GET form when the value changes (for filter <select>s): <AutoSubmitSelect name="status" defaultValue=…> */
export function AutoSubmitSelect({ className, children, ...p }: React.ComponentProps<"select">) {
  return (
    <select {...p} onChange={(e) => e.currentTarget.form?.requestSubmit()}
      className={cn("h-9 rounded-lg border border-line bg-white px-3 pr-8 text-sm text-ink focus:border-brand-500 focus:outline-none", className)}>
      {children}
    </select>
  );
}
/** window.print() button for payslips / letters / reports. */
export function PrintButton({ label = "Print / Save PDF" }: { label?: string }) {
  return <Button type="button" variant="outline" className="no-print" onClick={() => window.print()}>{label}</Button>;
}

/**
 * Drop-in replacement for useActionState that does NOT clear the form when the action returns an error:
 *   const [state, onSubmit, pending] = useFormAction(action);   <form onSubmit={onSubmit}>
 */
export function useFormAction(action: FormAction): [ActionResult | null, (e: React.FormEvent<HTMLFormElement>) => void, boolean] {
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const fd = new FormData(e.currentTarget);
    start(async () => { const r = await action(state, fd); if (r) setState(r); });
  };
  return [state, onSubmit, pending];
}
