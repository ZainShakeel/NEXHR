/** Server-rendered building blocks for the marketing site. */
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { cn } from "@/lib/format";

export function Container({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-6xl px-4 sm:px-6", className)}>{children}</div>;
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-brand-700">{children}</p>;
}

export function SectionHeading({ eyebrow, title, text, align = "center", as: Tag = "h2" }: { eyebrow?: string; title: ReactNode; text?: ReactNode; align?: "center" | "left"; as?: "h1" | "h2" }) {
  return (
    <div className={cn("max-w-2xl", align === "center" && "mx-auto text-center")}>
      {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
      <Tag className={cn("font-semibold tracking-tight text-ink", eyebrow && "mt-3", Tag === "h1" ? "text-4xl sm:text-5xl" : "text-3xl sm:text-[34px] sm:leading-tight")}>{title}</Tag>
      {text && <p className="mt-4 text-[17px] leading-relaxed text-muted">{text}</p>}
    </div>
  );
}

export function PrimaryCta({ href = "/register", children = "Start free trial", className }: { href?: string; children?: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 text-base font-semibold text-white shadow-sm transition-colors hover:bg-brand-700", className)}>
      {children}<ArrowRight className="h-4 w-4" aria-hidden />
    </Link>
  );
}
export function SecondaryCta({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex h-12 items-center justify-center rounded-xl border border-line bg-white px-6 text-base font-semibold text-ink transition-colors hover:border-brand-300 hover:bg-brand-50", className)}>
      {children}
    </Link>
  );
}

/** Accessible accordion built on native <details>. */
export function Faq({ items }: { items: { q: string; a: string }[] }) {
  return (
    <div className="mx-auto max-w-3xl divide-y divide-line rounded-2xl border border-line bg-white">
      {items.map((f) => (
        <details key={f.q} className="group px-5 sm:px-6">
          <summary className="flex list-none items-center justify-between gap-4 py-4 text-left text-base font-medium text-ink [&::-webkit-details-marker]:hidden">
            {f.q}
            <ChevronDown className="h-5 w-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <p className="pb-5 text-[15px] leading-relaxed text-muted">{f.a}</p>
        </details>
      ))}
    </div>
  );
}

/** Closing call-to-action band used at the bottom of every page. */
export function CtaBand({ title = "Run HR, attendance and payroll from one place", text = "Create your workspace in a minute. Free for 14 days, no card required." }: { title?: string; text?: string }) {
  return (
    <section aria-labelledby="cta-band" className="px-4 pb-20 sm:px-6">
      <div className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-brand-900 px-6 py-14 text-center sm:px-12">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(circle_at_20%_0%,rgba(51,165,119,0.5),transparent_55%),radial-gradient(circle_at_90%_100%,rgba(15,143,99,0.45),transparent_50%)]" />
        <div className="relative">
          <h2 id="cta-band" className="mx-auto max-w-2xl text-3xl font-semibold tracking-tight text-white sm:text-4xl">{title}</h2>
          <p className="mx-auto mt-4 max-w-xl text-[17px] text-brand-100">{text}</p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/register" className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-6 text-base font-semibold text-brand-800 hover:bg-brand-50 sm:w-auto">Start free trial<ArrowRight className="h-4 w-4" aria-hidden /></Link>
            <Link href="/contact" className="inline-flex h-12 w-full items-center justify-center rounded-xl border border-white/30 px-6 text-base font-semibold text-white hover:bg-white/10 sm:w-auto">Talk to us</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
