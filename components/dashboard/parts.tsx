/** Small presentational pieces shared by the dashboard sections (server-safe). */
import Link from "next/link";
import type { ReactNode } from "react";
import { CheckCircle2, ChevronRight, Circle } from "lucide-react";
import { cn } from "@/lib/format";
import { Card, Progress } from "@/components/ui";

/** Compact empty state for a dashboard card. */
export function MiniEmpty({ children }: { children: ReactNode }) {
  return <p className="px-5 py-8 text-center text-[13px] text-muted">{children}</p>;
}

/** One line in a dashboard list: main text, secondary text and something on the right. */
export function Row({ title, sub, right, href, icon }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; href?: string; icon?: ReactNode }) {
  const body = (
    <div className="flex items-center gap-3 px-5 py-2.5">
      {icon}
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-ink">{title}</div>
        {sub && <div className="truncate text-xs text-muted">{sub}</div>}
      </div>
      {right && <div className="shrink-0 text-right text-xs text-muted">{right}</div>}
    </div>
  );
  return <li className={cn(href && "hover:bg-canvas/60")}>{href ? <Link href={href} className="block">{body}</Link> : body}</li>;
}
export const List = ({ children }: { children: ReactNode }) => <ul className="divide-y divide-line">{children}</ul>;

/** "See all" link for a Section's actions slot. */
export function More({ href, children = "View all" }: { href: string; children?: ReactNode }) {
  return <Link href={href} className="inline-flex items-center text-[13px] font-medium text-brand-700 hover:text-brand-800">{children}<ChevronRight className="h-3.5 w-3.5" /></Link>;
}

/** A count that needs attention, linking to where it is handled. */
export function ActionTile({ label, count, href }: { label: string; count: number; href: string }) {
  return (
    <Link href={href} className={cn("flex items-center justify-between gap-3 rounded-lg border px-3.5 py-3 transition-colors", count > 0 ? "border-amber-200 bg-amber-50/60 hover:bg-amber-50" : "border-line bg-white hover:bg-canvas")}>
      <span className="text-[13px] font-medium text-ink">{label}</span>
      <span className={cn("text-lg font-semibold tabular-nums", count > 0 ? "text-amber-700" : "text-muted")}>{count}</span>
    </Link>
  );
}

export interface SetupStep { title: string; description: string; href: string; done: boolean }
/** Getting-started checklist shown to admins right after sign-up (`/dashboard?welcome=1`). */
export function SetupChecklist({ company, steps }: { company: string; steps: SetupStep[] }) {
  const done = steps.filter((s) => s.done).length;
  return (
    <Card className="mb-6 overflow-hidden border-brand-200">
      <div className="flex flex-wrap items-start justify-between gap-3 bg-brand-50/70 px-5 py-4">
        <div>
          <h2 className="text-base font-semibold text-ink">Welcome to NexHR — let us get {company} set up</h2>
          <p className="mt-0.5 text-[13px] text-muted">{done} of {steps.length} steps done. You can come back to these at any time.</p>
        </div>
        <Link href="/dashboard" className="rounded-lg border border-line bg-white px-3 py-1.5 text-[13px] font-medium text-ink hover:bg-canvas">Dismiss</Link>
      </div>
      <div className="px-5 pt-3"><Progress value={steps.length ? (done / steps.length) * 100 : 0} /></div>
      <ul className="grid gap-x-6 px-5 py-3 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.title}>
            <Link href={s.href} className="group flex items-start gap-2.5 rounded-lg py-2">
              {s.done ? <CheckCircle2 className="mt-0.5 h-[18px] w-[18px] shrink-0 text-brand-600" /> : <Circle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-muted/60" />}
              <span className="min-w-0">
                <span className={cn("block text-sm font-medium group-hover:text-brand-700", s.done ? "text-muted line-through decoration-muted/40" : "text-ink")}>{s.title}</span>
                <span className="block text-xs text-muted">{s.description}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
