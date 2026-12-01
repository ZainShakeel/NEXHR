import Link from "next/link";
import { redirect } from "next/navigation";
import { getPlatformSession, getSession } from "@/lib/session";
import { Field, Input } from "@/components/ui";
import { ActionForm } from "@/components/ui/client";
import { login } from "../actions";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  if (await getSession()) redirect("/dashboard");
  if (await getPlatformSession()) redirect("/platform");
  const { reset } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
      <p className="mt-1 text-sm text-muted">Welcome back. Enter your work e-mail to continue.</p>
      {reset && <div className="mt-4 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-[13px] text-brand-800">Password updated. Please sign in.</div>}
      <ActionForm action={login} submitLabel="Sign in" className="mt-6 [&_button[type=submit]]:h-10 [&_button[type=submit]]:w-full" resetOnSuccess={false}>
        <Field label="Work e-mail"><Input name="email" type="email" autoComplete="email" required autoFocus /></Field>
        <Field label="Password"><Input name="password" type="password" autoComplete="current-password" required /></Field>
        <div className="-mt-1 text-right"><Link href="/forgot" className="text-[13px] font-medium text-brand-700 hover:underline">Forgot password?</Link></div>
      </ActionForm>
      <p className="mt-6 text-sm text-muted">New to NexHR? <Link href="/register" className="font-medium text-brand-700 hover:underline">Start a free trial</Link></p>
    </>
  );
}
