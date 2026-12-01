import Link from "next/link";
import { Field, FormGrid, Input, Select } from "@/components/ui";
import { ActionForm } from "@/components/ui/client";
import { register } from "../actions";

export const metadata = { title: "Start your free trial" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const { plan } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Create your company workspace</h1>
      <p className="mt-1 text-sm text-muted">14-day free trial. No card required.</p>
      <ActionForm action={register} submitLabel="Create workspace" className="mt-6 [&_button[type=submit]]:h-10 [&_button[type=submit]]:w-full" resetOnSuccess={false}>
        <input type="hidden" name="plan" value={plan ?? ""} />
        <Field label="Company name" required><Input name="company" required autoFocus /></Field>
        <FormGrid>
          <Field label="Your name" required><Input name="name" autoComplete="name" required /></Field>
          <Field label="Phone"><Input name="phone" type="tel" autoComplete="tel" /></Field>
          <Field label="City"><Input name="city" /></Field>
          <Field label="Company size">
            <Select name="size" defaultValue="11-50">{["1-10", "11-50", "51-200", "201-500", "500+"].map((s) => <option key={s}>{s}</option>)}</Select>
          </Field>
        </FormGrid>
        <Field label="Work e-mail" required><Input name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Password" required hint="At least 8 characters"><Input name="password" type="password" autoComplete="new-password" minLength={8} required /></Field>
      </ActionForm>
      <p className="mt-6 text-sm text-muted">Already have an account? <Link href="/login" className="font-medium text-brand-700 hover:underline">Sign in</Link></p>
    </>
  );
}
