import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getCareersCompany } from "@/lib/recruitment/careers";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const company = await getCareersCompany((await params).slug);
  if (!company) return { title: "Careers" };
  return { title: { absolute: `Careers at ${company.name}` }, description: `Explore open positions and apply to join ${company.name}.` };
}

/** Public careers shell: company header and footer. No session is involved anywhere under /careers. */
export default async function CareersLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const company = await getCareersCompany((await params).slug);
  if (!company) notFound();
  const site = company.website ? (/^https?:\/\//i.test(company.website) ? company.website : `https://${company.website}`) : null;
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href={`/careers/${company.slug}`} className="flex min-w-0 items-center gap-3">
            {company.logoUrl ? <img src={company.logoUrl} alt="" className="h-9 w-9 shrink-0 rounded-lg object-contain" /> : (
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-600 text-base font-bold text-white">{company.name.slice(0, 1).toUpperCase()}</span>
            )}
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold text-ink">{company.name}</span>
              <span className="block text-xs leading-tight text-muted">Careers</span>
            </span>
          </Link>
          <nav className="flex shrink-0 items-center gap-4 text-sm font-medium">
            <Link href={`/careers/${company.slug}`} className="text-muted hover:text-brand-700">Open positions</Link>
            {site && <a href={site} target="_blank" rel="noreferrer" className="hidden text-muted hover:text-brand-700 sm:inline">Company website</a>}
          </nav>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-line bg-white">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-muted sm:px-6">
          <span>© {new Date().getFullYear()} {company.name}. All rights reserved.</span>
          <span>Powered by <Link href="/" className="font-medium text-brand-700 hover:underline">NexHR</Link></span>
        </div>
      </footer>
    </div>
  );
}
