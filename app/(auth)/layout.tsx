import Image from "next/image";
import Link from "next/link";
import { Toaster } from "@/components/ui/client";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <Toaster>
      <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
        <div className="flex flex-col px-6 py-8 sm:px-12">
          <Link href="/" className="inline-flex items-center"><Image src="/nexhr-logo.png" alt="NexHR" width={150} height={62} priority className="h-12 w-auto" /></Link>
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">{children}</div>
          <p className="text-xs text-muted">© {new Date().getFullYear()} NexHR. Smarter People. Stronger Business.</p>
        </div>
        <div className="relative hidden overflow-hidden bg-brand-900 lg:block">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(51,165,119,0.45),transparent_55%)]" />
          <div className="relative flex h-full flex-col justify-center px-14 text-white">
            <h2 className="max-w-md text-3xl font-semibold leading-tight tracking-tight">One place for your people, time and payroll.</h2>
            <ul className="mt-8 space-y-4 text-[15px] text-brand-100">
              {["Employee records, documents and org chart", "Geo-fenced attendance, shifts and leave with automatic balances", "One-click payroll with tax, EOBI, loans and payslips", "Hiring pipeline, onboarding checklists and performance reviews"].map((t) => (
                <li key={t} className="flex gap-3"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-300" />{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </Toaster>
  );
}
