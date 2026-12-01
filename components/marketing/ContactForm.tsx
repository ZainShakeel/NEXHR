"use client";
import { useFormAction } from "@/components/ui/client";
import { useState } from "react";
import { CircleCheck, Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/action";

const control = "w-full rounded-xl border border-line bg-white px-3.5 text-[15px] text-ink placeholder:text-muted/70 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20";
const labelCls = "mb-1.5 block text-sm font-medium text-ink";

/** Contact form posting to a server action; replaced by a confirmation once the message is stored. */
export function ContactForm({ action }: { action: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult> }) {
  const [state, formAction, pending] = useFormAction(action);
  // Controlled fields keep what the visitor typed when the server reports a validation error.
  const [v, setV] = useState({ name: "", company: "", email: "", phone: "", message: "" });
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [k]: e.target.value })) });

  if (state?.ok) {
    return (
      <div role="status" className="flex flex-col items-center rounded-2xl border border-brand-200 bg-brand-50 px-6 py-14 text-center">
        <CircleCheck className="h-12 w-12 text-brand-600" aria-hidden />
        <h2 className="mt-4 text-2xl font-semibold tracking-tight text-ink">Thank you, your message is on its way</h2>
        <p className="mt-2 max-w-md text-[15px] text-muted">{state.message ?? "We have received your message and will reply by e-mail."}</p>
      </div>
    );
  }

  return (
    <form onSubmit={formAction} className="relative space-y-5 rounded-2xl border border-line bg-white p-6 shadow-card sm:p-8">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="cf-name" className={labelCls}>Your name <span className="text-red-500" aria-hidden>*</span></label>
          <input id="cf-name" name="name" {...bind("name")} required maxLength={100} autoComplete="name" className={`${control} h-11`} />
        </div>
        <div>
          <label htmlFor="cf-company" className={labelCls}>Company</label>
          <input id="cf-company" name="company" {...bind("company")} maxLength={120} autoComplete="organization" className={`${control} h-11`} />
        </div>
        <div>
          <label htmlFor="cf-email" className={labelCls}>Work e-mail <span className="text-red-500" aria-hidden>*</span></label>
          <input id="cf-email" name="email" {...bind("email")} type="email" required maxLength={160} autoComplete="email" className={`${control} h-11`} />
        </div>
        <div>
          <label htmlFor="cf-phone" className={labelCls}>Phone</label>
          <input id="cf-phone" name="phone" {...bind("phone")} type="tel" maxLength={30} autoComplete="tel" placeholder="03xx xxxxxxx" className={`${control} h-11`} />
        </div>
      </div>
      <div>
        <label htmlFor="cf-message" className={labelCls}>How can we help? <span className="text-red-500" aria-hidden>*</span></label>
        <textarea id="cf-message" name="message" {...bind("message")} required rows={5} minLength={10} maxLength={3000} className={`${control} py-3`} />
      </div>
      {/* Honeypot: real visitors never see or fill this field. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="cf-website">Website</label>
        <input id="cf-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      {state && !state.ok && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{state.error}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">We only use these details to reply to you.</p>
        <button type="submit" disabled={pending} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 text-base font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-60">
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Send message
        </button>
      </div>
    </form>
  );
}
