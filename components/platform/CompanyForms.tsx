"use client";
import { useState, useTransition } from "react";
import { Check, Copy, KeyRound, Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/action";
import { fmtDate, parseDate } from "@/lib/dates";
import { Button, Field, FormGrid, Input, Select, Textarea } from "@/components/ui";
import { ActionForm, useToast } from "@/components/ui/client";
import { periodEnd } from "@/lib/platform/billing";

type FormAction = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;
export interface PlanOption { id: string; name: string; priceMonthly: number; priceYearly: number; currency: string; isActive: boolean }

/** Record a subscription payment: the amount follows the plan price and the end date is computed from the start date and cycle. */
export function PaymentForm({ action, plans, defaultPlanId, defaultStart }: { action: FormAction; plans: PlanOption[]; defaultPlanId: string | null; defaultStart: string }) {
  const first = plans.find((p) => p.id === defaultPlanId) ?? plans[0];
  const [planId, setPlanId] = useState(first?.id ?? "");
  const [cycle, setCycle] = useState("MONTHLY");
  const [amount, setAmount] = useState(first ? String(first.priceMonthly || "") : "");
  const [start, setStart] = useState(defaultStart);
  const plan = plans.find((p) => p.id === planId);
  const priceOf = (p: PlanOption | undefined, c: string) => (p ? String((c === "YEARLY" ? p.priceYearly : p.priceMonthly) || "") : "");
  const startDate = parseDate(start);
  const end = startDate ? periodEnd(startDate, cycle) : null;

  return (
    <ActionForm action={action} submitLabel="Record payment" resetOnSuccess={false}>
      <FormGrid>
        <Field label="Plan" required>
          <Select name="planId" value={planId} required onChange={(e) => { setPlanId(e.target.value); setAmount(priceOf(plans.find((p) => p.id === e.target.value), cycle)); }}>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}{p.isActive ? "" : " (inactive)"}</option>)}
          </Select>
        </Field>
        <Field label="Billing cycle" required>
          <Select name="cycle" value={cycle} onChange={(e) => { setCycle(e.target.value); setAmount(priceOf(plan, e.target.value)); }}>
            <option value="MONTHLY">Monthly</option>
            <option value="YEARLY">Yearly</option>
          </Select>
        </Field>
        <Field label={`Amount received${plan ? ` (${plan.currency})` : ""}`} required hint="Pre-filled from the plan price; change it for discounts.">
          <Input name="amount" type="number" min="0" step="0.01" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Period starts" required>
          <Input name="startDate" type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
      </FormGrid>
      <div className="rounded-lg bg-brand-50 px-3 py-2 text-[13px] text-brand-900">
        {end ? <>Period ends on <strong>{fmtDate(end)}</strong>. The company becomes <strong>Active</strong> on {plan?.name ?? "this plan"}.</> : "Choose a start date to see when the period ends."}
      </div>
      <FormGrid>
        <Field label="Payment reference" hint="Bank transfer id, cheque or invoice number"><Input name="reference" maxLength={120} /></Field>
        <Field label="Notes"><Textarea name="notes" rows={1} maxLength={500} /></Field>
      </FormGrid>
    </ActionForm>
  );
}

/** Creates a temporary owner password and shows it exactly once. */
export function ResetOwnerPassword({ action, ownerEmail }: { action: () => Promise<ActionResult>; ownerEmail: string }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [password, setPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <Button type="button" variant="outline" disabled={pending}
        onClick={() => {
          if (!window.confirm(`Reset the password of ${ownerEmail}? Their current password stops working immediately.`)) return;
          start(async () => {
            const r = await action();
            const pw = (r.data as { password?: string } | undefined)?.password;
            if (r.ok && pw) { setPassword(pw); setCopied(false); toast(r.message ?? "Temporary password created"); }
            else toast(r.error ?? "Something went wrong", false);
          });
        }}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}Reset owner password
      </Button>
      {password && (
        <div role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-900">
          <p className="font-medium">Temporary password for {ownerEmail}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded-md border border-amber-200 bg-white px-2.5 py-1 font-mono text-sm tracking-wide text-ink">{password}</code>
            <Button type="button" variant="outline" size="sm" onClick={() => { navigator.clipboard?.writeText(password).then(() => setCopied(true)).catch(() => {}); }}>
              {copied ? <Check className="h-4 w-4 text-brand-600" /> : <Copy className="h-4 w-4" />}{copied ? "Copied" : "Copy"}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setPassword(null)}>Hide</Button>
          </div>
          <p className="mt-2 text-xs">Shown only once. Share it with the owner over a trusted channel; they must choose a new password when they sign in.</p>
        </div>
      )}
    </div>
  );
}
