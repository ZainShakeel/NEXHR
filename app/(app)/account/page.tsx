import { requireSession } from "@/lib/session";
import { Field, Input, PageHeader, Section } from "@/components/ui";
import { ActionForm } from "@/components/ui/client";
import { changePassword } from "@/app/(auth)/actions";

export const metadata = { title: "Account" };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ first?: string }> }) {
  const s = await requireSession();
  const { first } = await searchParams;
  return (
    <div className="max-w-xl">
      <PageHeader title="Account security" description={s.email} />
      {(first || s.mustChangePassword) && <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">You are using a temporary password. Please set your own password now.</div>}
      <Section title="Change password">
        <ActionForm action={changePassword} submitLabel="Update password">
          <Field label="Current password"><Input name="current" type="password" autoComplete="current-password" required /></Field>
          <Field label="New password" hint="At least 8 characters"><Input name="password" type="password" autoComplete="new-password" minLength={8} required /></Field>
          <Field label="Confirm new password"><Input name="confirm" type="password" autoComplete="new-password" minLength={8} required /></Field>
        </ActionForm>
      </Section>
    </div>
  );
}
