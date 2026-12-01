import { Field, Input } from "@/components/ui";
import { ActionForm } from "@/components/ui/client";
import { resetPassword } from "../../actions";

export const metadata = { title: "Set a new password" };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Set a new password</h1>
      <ActionForm action={resetPassword.bind(null, token)} submitLabel="Update password" className="mt-6 [&_button[type=submit]]:h-10 [&_button[type=submit]]:w-full">
        <Field label="New password" hint="At least 8 characters"><Input name="password" type="password" autoComplete="new-password" minLength={8} required autoFocus /></Field>
        <Field label="Confirm new password"><Input name="confirm" type="password" autoComplete="new-password" minLength={8} required /></Field>
      </ActionForm>
    </>
  );
}
