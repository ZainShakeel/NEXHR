import Image from "next/image";
import Link from "next/link";
import { Header } from "@/components/marketing/Header";

const FOOTER = [
  { title: "Product", links: [{ href: "/features", label: "Features" }, { href: "/pricing", label: "Pricing" }, { href: "/register", label: "Start free trial" }] },
  { title: "Company", links: [{ href: "/about", label: "About" }, { href: "/contact", label: "Contact" }] },
  { title: "Account", links: [{ href: "/login", label: "Sign in" }, { href: "/forgot", label: "Forgot password" }] },
];

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-white text-[15px] text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow-lg">Skip to content</a>
      <Header />
      <main id="main" className="flex-1">{children}</main>
      <footer className="border-t border-line bg-canvas">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_2fr]">
          <div>
            <Link href="/" aria-label="NexHR home" className="inline-flex"><Image src="/nexhr-logo.png" alt="NexHR" width={150} height={62} className="h-12 w-auto mix-blend-multiply" /></Link>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted">HR, attendance and payroll software for growing companies in Pakistan. Smarter People. Stronger Business.</p>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {FOOTER.map((g) => (
              <div key={g.title}>
                <h2 className="text-sm font-semibold text-ink">{g.title}</h2>
                <ul className="mt-3 space-y-2 text-sm">
                  {g.links.map((l) => <li key={l.href}><Link href={l.href} className="text-muted hover:text-brand-700">{l.label}</Link></li>)}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="border-t border-line">
          <p className="mx-auto max-w-6xl px-4 py-5 text-sm text-muted sm:px-6">© {new Date().getFullYear()} NexHR. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
