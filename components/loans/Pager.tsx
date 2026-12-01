import Link from "next/link";
import { buttonClass } from "@/components/ui";

/** "Page x of y" footer with previous / next links that keep the current query string. */
export function Pager({ base, params, page, pages, total }: { base: string; params: Record<string, string | undefined>; page: number; pages: number; total: number }) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v && k !== "page") q.set(k, v); });
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[13px] text-muted">
      <span>Page {page} of {pages} · {total} records</span>
      <div className="flex gap-2">
        {page > 1 ? <Link href={href(page - 1)} className={buttonClass("outline", "sm")}>Previous</Link> : <span className={buttonClass("outline", "sm", "pointer-events-none opacity-50")}>Previous</span>}
        {page < pages ? <Link href={href(page + 1)} className={buttonClass("outline", "sm")}>Next</Link> : <span className={buttonClass("outline", "sm", "pointer-events-none opacity-50")}>Next</span>}
      </div>
    </div>
  );
}

/** Parses `?page=` into a 1-based page number and Prisma skip/take. */
export function paging(pageParam: string | undefined, total: number, size = 25) {
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pages, Math.max(1, parseInt(pageParam ?? "1", 10) || 1));
  return { page, pages, skip: (page - 1) * size, take: size };
}
