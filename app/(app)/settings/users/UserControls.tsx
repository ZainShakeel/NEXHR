"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, KeyRound, Loader2, UserPlus } from "lucide-react";
import type { ActionResult } from "@/lib/action";
import { Button, Field, Input, Select, buttonClass } from "@/components/ui";
import { ActionForm, Modal, useToast } from "@/components/ui/client";
import { changeUserRole, inviteUser, resetUserPassword } from "./actions";

type Secret = { name: string; email: string; password: string };
const secretOf = (r: ActionResult) => (r.ok && r.data && typeof r.data === "object" && "password" in r.data ? (r.data as Secret) : null);

/** Shows a temporary password exactly once (it is never stored in readable form). */
function SecretDialog({ secret, onClose }: { secret: Secret; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-[rgb(10_30_22/0.45)] p-4" role="dialog" aria-modal="true" aria-label="Temporary password">
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-5 text-left shadow-2xl">
        <h2 className="text-base font-semibold text-ink">Temporary password for {secret.name}</h2>
        <p className="mt-1 text-[13px] text-muted">It has been e-mailed to {secret.email}. Copy it now if you want to pass it on yourself — it will not be shown again. They must choose a new password when they sign in.</p>
        <div className="mt-4 flex items-center gap-2">
          <code className="min-w-0 flex-1 select-all rounded-lg border border-line bg-canvas px-3 py-2 text-[15px] font-semibold tracking-wide text-ink">{secret.password}</code>
          <button type="button" className={buttonClass("outline")} onClick={() => { navigator.clipboard?.writeText(secret.password).then(() => setCopied(true)).catch(() => {}); }}>
            {copied ? <Check className="h-4 w-4 text-brand-600" /> : <Copy className="h-4 w-4" />}{copied ? "Copied" : "Copy"}
          </button>
        </div>
        <div className="mt-5 flex justify-end"><Button type="button" onClick={onClose}>Done</Button></div>
      </div>
    </div>
  );
}

export function ResetPasswordButton({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [secret, setSecret] = useState<Secret | null>(null);
  return (
    <>
      <button type="button" disabled={pending} title="Reset password" className={buttonClass("outline", "sm")}
        onClick={() => {
          if (!window.confirm(`Reset the password of ${name}? Their current password stops working immediately.`)) return;
          start(async () => {
            const r = await resetUserPassword(userId);
            if (r.ok) { setSecret(secretOf(r)); router.refresh(); } else toast(r.error ?? "Something went wrong", false);
          });
        }}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}Reset password
      </button>
      {secret && <SecretDialog secret={secret} onClose={() => setSecret(null)} />}
    </>
  );
}

/** Role dropdown that saves on change (after a confirmation). */
export function RoleSelect({ userId, name, role, options }: { userId: string; name: string; role: string; options: { value: string; label: string }[] }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [value, setValue] = useState(role);
  return (
    <select value={value} disabled={pending} aria-label={`Role of ${name}`}
      className="h-8 rounded-lg border border-line bg-white px-2 pr-7 text-[13px] text-ink focus:border-brand-500 focus:outline-none disabled:opacity-60"
      onChange={(e) => {
        const next = e.currentTarget.value;
        const label = options.find((o) => o.value === next)?.label ?? next;
        const question = next === "OWNER"
          ? `Transfer ownership of the company to ${name}? You will become an HR admin and only ${name} will be able to manage admins and ownership.`
          : `Change the role of ${name} to ${label}?`;
        if (!window.confirm(question)) return;
        setValue(next);
        start(async () => {
          const r = await changeUserRole(userId, next);
          if (r.ok) { if (r.message) toast(r.message); router.refresh(); } else { setValue(role); toast(r.error ?? "Something went wrong", false); }
        });
      }}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function InviteUser({ canInviteAdmin }: { canInviteAdmin: boolean }) {
  const [secret, setSecret] = useState<Secret | null>(null);
  return (
    <>
      <Modal trigger={<Button><UserPlus className="h-4 w-4" />Invite user</Button>} title="Invite a user" description="Creates a login that is not linked to an employee record - for an accountant, consultant or co-founder who is not on payroll.">
        <ActionForm action={inviteUser} submitLabel="Send invitation" onDone={(r) => setSecret(secretOf(r))}>
          <Field label="Full name" required><Input name="name" required maxLength={100} /></Field>
          <Field label="Work e-mail" required hint="A temporary password is e-mailed to this address."><Input type="email" name="email" required maxLength={120} /></Field>
          <Field label="Role" required hint={canInviteAdmin ? "HR admins can manage the whole workspace." : "Only the company owner can invite another HR admin."}>
            <Select name="role" defaultValue={canInviteAdmin ? "HR_ADMIN" : "MANAGER"}>
              {canInviteAdmin && <option value="HR_ADMIN">HR admin</option>}
              <option value="MANAGER">Manager</option>
              <option value="EMPLOYEE">Employee</option>
            </Select>
          </Field>
        </ActionForm>
      </Modal>
      {secret && <SecretDialog secret={secret} onClose={() => setSecret(null)} />}
    </>
  );
}
