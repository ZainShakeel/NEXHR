import Link from "next/link";
import { buttonClass } from "@/components/ui";
import { cn } from "@/lib/format";

/** "Showing 1-25 of 80" with previous / next links that keep the current query string. */
export function Pager({ base, page, pageSize, total, params, pageParam = "page" }: { base: string; page: number; pageSize: number; total: number; params?: Record<string, string | undefined>; pageParam?: string }) {
  if (total <= pageSize) return null;
  const pages = Math.ceil(total / pageSize);
  const href = (p: number) => {
    const q = new URLSearchParams();
    Object.entries(params ?? {}).forEach(([k, v]) => v && k !== pageParam && q.set(k, v));
    if (p > 1) q.set(pageParam, String(p));
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[13px] text-muted">
      <span>Showing {from}-{to} of {total}</span>
      <span className="flex items-center gap-2">
        <Link href={href(page - 1)} aria-disabled={page <= 1} tabIndex={page <= 1 ? -1 : undefined} className={cn(buttonClass("outline", "sm"), page <= 1 && "pointer-events-none opacity-50")}>Previous</Link>
        <span className="tabular-nums">Page {page} of {pages}</span>
        <Link href={href(page + 1)} aria-disabled={page >= pages} tabIndex={page >= pages ? -1 : undefined} className={cn(buttonClass("outline", "sm"), page >= pages && "pointer-events-none opacity-50")}>Next</Link>
      </span>
    </nav>
  );
}
