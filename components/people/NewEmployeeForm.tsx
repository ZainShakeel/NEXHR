"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Copy, Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/action";
import { Button, Card, Checkbox, Field, FormGrid, Input, Select, buttonClass } from "@/components/ui";
import { ACCESS_ROLES, EMPLOYMENT_TYPES, ROLE_LABEL, WORK_MODES, type OrgOptions } from "@/lib/people/constants";
import { BankFields, ContactFields, FormSection, IdentityFields, Options, PlainOptions } from "./fields";

type Created = { id: string; code: string; name: string; email: string; tempPassword: string | null };

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className={buttonClass("outline", "sm")}
      onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard unavailable: the value stays selectable */ } }}>
      <Copy className="h-3.5 w-3.5" />{copied ? "Copied" : "Copy"}
    </button>
  );
}

export function NewEmployeeForm({ action, options, today, currency, probationMonths }: {
  action: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>; options: OrgOptions; today: string; currency: string; probationMonths: number;
}) {
  // Submitted by hand (not via the form `action`) so a validation error does not wipe this long form.
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const [dismissed, setDismissed] = useState<ActionResult | null>(null);
  const created = state?.ok && state !== dismissed ? (state.data as Created) : null;

  if (created) {
    return (
      <Card className="mx-auto max-w-xl p-6 text-center">
        <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-600"><CheckCircle2 className="h-6 w-6" /></div>
        <h2 className="text-lg font-semibold text-ink">{created.name} has been added</h2>
        <p className="mt-1 text-sm text-muted">Leave balances, the salary structure and the onboarding checklist were set up automatically, and a welcome e-mail was sent.</p>
        <dl className="mt-5 space-y-3 rounded-lg border border-line bg-canvas/60 p-4 text-left text-sm">
          <div className="flex items-center justify-between gap-3"><dt className="text-muted">Employee code</dt><dd className="font-semibold text-ink">{created.code}</dd></div>
          <div className="flex items-center justify-between gap-3"><dt className="text-muted">Sign-in e-mail</dt><dd className="break-all font-medium text-ink">{created.email}</dd></div>
          {created.tempPassword && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <dt className="text-muted">Temporary password</dt>
              <dd className="flex items-center gap-2"><code className="select-all rounded bg-white px-2 py-1 font-mono text-[13px] text-ink ring-1 ring-line">{created.tempPassword}</code><CopyButton text={created.tempPassword} /></dd>
            </div>
          )}
        </dl>
        {created.tempPassword && <p className="mt-3 text-xs text-muted">Copy the password now - it is shown only once. The employee will be asked to choose a new one at first sign-in.</p>}
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href={`/people/${created.id}`} className={buttonClass("primary")}>View profile</Link>
          <Button type="button" variant="outline" onClick={() => setDismissed(state)}>Add another</Button>
          <Link href="/people" className={buttonClass("ghost")}>Back to directory</Link>
        </div>
      </Card>
    );
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); start(async () => setState(await action(null, fd))); }}>
      <Card className="space-y-8 p-5 sm:p-6">
        <FormSection title="Personal" description="Identity and contact details.">
          <IdentityFields />
          <ContactFields />
        </FormSection>

        <FormSection title="Job" description="The work e-mail is also the employee's sign-in.">
          <FormGrid cols={3}>
            <Field label="Work e-mail" required hint="Used to sign in"><Input name="email" type="email" required placeholder="name@company.com" /></Field>
            <Field label="Join date" required><Input name="joinDate" type="date" required defaultValue={today} /></Field>
            <Field label="Department"><Select name="departmentId" defaultValue=""><Options items={options.departments} empty="Not assigned" /></Select></Field>
            <Field label="Designation"><Select name="designationId" defaultValue=""><Options items={options.designations} empty="Not assigned" /></Select></Field>
            <Field label="Branch"><Select name="branchId" defaultValue=""><Options items={options.branches} empty="Not assigned" /></Select></Field>
            <Field label="Shift"><Select name="shiftId" defaultValue=""><Options items={options.shifts} empty="Company default shift" /></Select></Field>
            <Field label="Reporting manager"><Select name="managerId" defaultValue=""><Options items={options.managers} empty="No manager" /></Select></Field>
            <Field label="Employment type"><Select name="employmentType" defaultValue="FULL_TIME"><PlainOptions items={EMPLOYMENT_TYPES} human /></Select></Field>
            <Field label="Work mode"><Select name="workMode" defaultValue="ONSITE"><PlainOptions items={WORK_MODES} human /></Select></Field>
            <Field label="Contract end date" hint="For contract / intern staff"><Input name="contractEndDate" type="date" /></Field>
          </FormGrid>
          <Checkbox name="confirmed" label={probationMonths > 0 ? `Already confirmed (skip the ${probationMonths}-month probation)` : "Already confirmed (skip probation)"} />
        </FormSection>

        <FormSection title="Compensation & bank" description="A salary structure with the company's default allowances is created from the basic salary.">
          <FormGrid cols={3}>
            <Field label={`Monthly basic salary (${currency})`} hint="Leave empty to set it later in Payroll"><Input name="basicSalary" type="number" min={0} step="0.01" inputMode="decimal" /></Field>
          </FormGrid>
          <BankFields />
        </FormSection>

        <FormSection title="System access" description="What this person can do in NexHR.">
          <FormGrid cols={3}>
            <Field label="Role" hint="Managers approve their team's requests; HR admins manage the whole company.">
              <Select name="role" defaultValue="EMPLOYEE">{ACCESS_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select>
            </Field>
          </FormGrid>
        </FormSection>

        {state && !state.ok && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{state.error}</div>}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
          <Link href="/people" className={buttonClass("ghost")}>Cancel</Link>
          <Button type="submit" disabled={pending}>{pending && <Loader2 className="h-4 w-4 animate-spin" />}Create employee</Button>
        </div>
      </Card>
    </form>
  );
}
