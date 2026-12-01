"use client";
/** Public job application form (careers site). Shows a thank-you state once the application is received. */
import { useFormAction } from "@/components/ui/client";
import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/action";
import { Button, Field, FormGrid, Input, Textarea } from "@/components/ui";

export function ApplyForm({ action, jobTitle, companyName, currency, backHref }: {
  action: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>; jobTitle: string; companyName: string; currency: string; backHref: string;
}) {
  const [state, formAction, pending] = useFormAction(action);
  const [fileError, setFileError] = useState<string | null>(null);
  if (state?.ok) {
    return (
      <div className="px-2 py-8 text-center" role="status">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-brand-50 text-brand-600"><CheckCircle2 className="h-7 w-7" /></div>
        <h3 className="text-lg font-semibold text-ink">Thank you for applying</h3>
        <p className="mx-auto mt-2 max-w-sm text-sm text-muted">
          Your application for <strong className="font-medium text-ink">{jobTitle}</strong> has been received. The {companyName} hiring team will review it and contact you by e-mail if there is a match.
        </p>
        <a href={backHref} className="mt-5 inline-block text-sm font-medium text-brand-700 hover:underline">View other open positions</a>
      </div>
    );
  }
  return (
    <form onSubmit={formAction} className="space-y-4">
      <FormGrid cols={2}>
        <Field label="Full name" required><Input name="name" required maxLength={120} autoComplete="name" /></Field>
        <Field label="E-mail" required><Input name="email" type="email" required maxLength={160} autoComplete="email" /></Field>
        <Field label="Phone" required><Input name="phone" type="tel" required maxLength={40} autoComplete="tel" /></Field>
        <Field label="Current company"><Input name="currentCompany" maxLength={120} autoComplete="organization" /></Field>
        <Field label={`Expected salary (${currency} / month)`}><Input name="expectedSalary" type="number" min={0} step="any" inputMode="decimal" /></Field>
        <Field label="Notice period (days)"><Input name="noticePeriodDays" type="number" min={0} max={365} step={1} inputMode="numeric" /></Field>
      </FormGrid>
      <Field label="Resume" required hint="PDF or Word document, up to 5 MB">
        <Input name="resume" type="file" required onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          setFileError(!f ? null : f.size > 5 * 1024 * 1024 ? "This file is larger than 5 MB. Please attach a smaller resume." : !/\.(pdf|docx?)$/i.test(f.name) ? "Please attach a PDF or Word document." : null);
        }} accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" />
      </Field>
      <Field label="Cover letter" hint="Optional — tell us why you are a great fit"><Textarea name="coverLetter" rows={5} maxLength={5000} /></Field>
      {/* Honeypot: hidden from people and assistive technology; bots that fill every field are ignored. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      {fileError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{fileError}</div>}
      {state && !state.ok && !fileError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{state.error}</div>}
      <Button type="submit" size="lg" disabled={pending || Boolean(fileError)} className="w-full">{pending && <Loader2 className="h-4 w-4 animate-spin" />}Submit application</Button>
      <p className="text-center text-xs text-muted">Your details are shared only with the {companyName} hiring team.</p>
    </form>
  );
}
