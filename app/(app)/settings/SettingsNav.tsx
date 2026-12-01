"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/format";

export function SettingsNav({ items }: { items: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav className="no-print flex gap-1 overflow-x-auto lg:flex-col" aria-label="Settings">
      <div className="hidden px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted lg:block">Settings</div>
      {items.map((i) => (
        <Link key={i.href} href={i.href} className={cn("rounded-lg px-3 py-2 text-[13.5px] font-medium whitespace-nowrap", pathname.startsWith(i.href) ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-white hover:text-ink")}>{i.label}</Link>
      ))}
    </nav>
  );
}
