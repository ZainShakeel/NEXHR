"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/format";

const NAV = [
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

/** Sticky site header with a collapsible menu on small screens. */
export function Header() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const isOn = (href: string) => pathname === href || pathname.startsWith(href + "/");

  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-white/90 backdrop-blur supports-[backdrop-filter]:bg-white/75">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" aria-label="NexHR home" className="flex shrink-0 items-center">
          <Image src="/nexhr-logo.png" alt="NexHR" width={150} height={62} priority className="h-11 w-auto" />
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={isOn(n.href) ? "page" : undefined}
              className={cn("rounded-lg px-3 py-2 text-[15px] font-medium", isOn(n.href) ? "text-brand-700" : "text-slate-600 hover:text-ink")}>
              {n.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <Link href="/login" className="rounded-lg px-3 py-2 text-[15px] font-medium text-slate-600 hover:text-ink">Sign in</Link>
          <Link href="/register" className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-4 text-[15px] font-semibold text-white shadow-sm hover:bg-brand-700">Start free trial</Link>
        </div>

        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "Close menu" : "Open menu"}
          className="grid h-10 w-10 place-items-center rounded-lg border border-line text-ink md:hidden">
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      <div id="mobile-menu" hidden={!open} className="border-t border-line bg-white md:hidden">
        <nav aria-label="Mobile" className="mx-auto flex max-w-6xl flex-col px-4 py-3 sm:px-6">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={isOn(n.href) ? "page" : undefined}
              className={cn("rounded-lg px-3 py-2.5 text-base font-medium", isOn(n.href) ? "bg-brand-50 text-brand-800" : "text-ink hover:bg-canvas")}>
              {n.label}
            </Link>
          ))}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
            <Link href="/login" className="inline-flex h-11 items-center justify-center rounded-lg border border-line text-[15px] font-medium text-ink hover:bg-canvas">Sign in</Link>
            <Link href="/register" className="inline-flex h-11 items-center justify-center rounded-lg bg-brand-600 text-[15px] font-semibold text-white hover:bg-brand-700">Start free trial</Link>
          </div>
        </nav>
      </div>
    </header>
  );
}
