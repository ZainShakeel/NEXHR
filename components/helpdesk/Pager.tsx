import Link from "next/link";
import { buttonClass } from "@/components/ui";
import { cn } from "@/lib/format";

/** Previous / next pagination driven by `?page=`. `params` are the other query values to keep. */
export function Pager({ base, page, pageSize, total, params }: { base: string; page: number; pageSize: number; total: number; params?: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const href = (p: number) => {
    const q = new URLSearchParams();
    Object.entries(params ?? {}).forEach(([k, v]) => v && q.set(k, v));
    if (p > 1) q.set("page", String(p));
    const qs = q.toString();
    return qs ? `${base}?${qs}` : base;
  };
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[13px] text-muted">
      <span>Showing {from}–{to} of {total}</span>
      <div className="flex items-center gap-2">
        <Link href={href(page - 1)} aria-disabled={page <= 1} className={cn(buttonClass("outline", "sm"), page <= 1 && "pointer-events-none opacity-50")}>Previous</Link>
        <span>Page {page} of {pages}</span>
        <Link href={href(page + 1)} aria-disabled={page >= pages} className={cn(buttonClass("outline", "sm"), page >= pages && "pointer-events-none opacity-50")}>Next</Link>
      </div>
    </div>
  );
}
