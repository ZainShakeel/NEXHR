import Link from "next/link";
import { Field, Input } from "@/components/ui";
import { ActionForm } from "@/components/ui/client";
import { requestReset } from "../actions";

export const metadata = { title: "Forgot password" };

export default function ForgotPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-1 text-sm text-muted">We will e-mail you a link to set a new password.</p>
      <ActionForm action={requestReset} submitLabel="Send reset link" className="mt-6 [&_button[type=submit]]:h-10 [&_button[type=submit]]:w-full">
        <Field label="Work e-mail"><Input name="email" type="email" autoComplete="email" required autoFocus /></Field>
      </ActionForm>
      <p className="mt-6 text-sm text-muted"><Link href="/login" className="font-medium text-brand-700 hover:underline">Back to sign in</Link></p>
    </>
  );
}
