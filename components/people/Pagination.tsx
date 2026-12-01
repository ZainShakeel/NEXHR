import Link from "next/link";
import { buttonClass } from "@/components/ui";
import { cn } from "@/lib/format";

/** "Showing 1-25 of 240" with previous / next links that keep the current query. */
export function Pagination({ base, params, page, pageSize, total, noun = "employees" }: {
  base: string; params: Record<string, string | undefined>; page: number; pageSize: number; total: number; noun?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const href = (p: number) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v && k !== "page" && q.set(k, v));
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  const from = (page - 1) * pageSize + 1, to = Math.min(total, page * pageSize);
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[13px] text-muted">
      <span>Showing {from}-{to} of {total} {noun}</span>
      {pages > 1 && (
        <span className="flex items-center gap-2">
          <Link href={href(page - 1)} aria-disabled={page <= 1} className={cn(buttonClass("outline", "sm"), page <= 1 && "pointer-events-none opacity-50")}>Previous</Link>
          <span>Page {page} of {pages}</span>
          <Link href={href(page + 1)} aria-disabled={page >= pages} className={cn(buttonClass("outline", "sm"), page >= pages && "pointer-events-none opacity-50")}>Next</Link>
        </span>
      )}
    </div>
  );
}
