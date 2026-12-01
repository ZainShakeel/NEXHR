/**
 * Server-safe UI primitives (no hooks). Import from "@/components/ui".
 * Interactive pieces (Modal, ActionForm, ActionButton, Toaster …) live in "@/components/ui/client".
 */
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn, initials } from "@/lib/format";

// ── Button ──
type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline";
type Size = "sm" | "md" | "lg" | "icon";
export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:pointer-events-none select-none",
    size === "sm" && "h-8 px-3 text-[13px]",
    size === "md" && "h-9 px-4 text-sm",
    size === "lg" && "h-11 px-5 text-[15px]",
    size === "icon" && "h-8 w-8",
    variant === "primary" && "bg-brand-600 text-white hover:bg-brand-700 shadow-sm",
    variant === "secondary" && "bg-brand-50 text-brand-800 hover:bg-brand-100",
    variant === "outline" && "border border-line bg-white text-ink hover:bg-canvas",
    variant === "ghost" && "text-muted hover:bg-canvas hover:text-ink",
    variant === "danger" && "bg-red-600 text-white hover:bg-red-700 shadow-sm",
    className,
  );
}
export function Button({ variant, size, className, ...p }: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button {...p} className={buttonClass(variant, size, className)} />;
}
/** A link styled as a button. */
export function LinkButton({ variant, size, className, ...p }: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link {...p} className={buttonClass(variant, size, className)} />;
}

// ── Form controls ──
const control = "w-full rounded-lg border border-line bg-white px-3 text-sm text-ink placeholder:text-muted/70 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:bg-canvas disabled:text-muted";
export function Input({ className, ...p }: ComponentProps<"input">) {
  return <input {...p} className={cn(control, "h-9", p.type === "file" && "h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-1 file:text-sm file:font-medium file:text-brand-800", className)} />;
}
export function Textarea({ className, ...p }: ComponentProps<"textarea">) {
  return <textarea rows={3} {...p} className={cn(control, "py-2", className)} />;
}
export function Select({ className, children, ...p }: ComponentProps<"select">) {
  return <select {...p} className={cn(control, "h-9 pr-8", className)}>{children}</select>;
}
export function Checkbox({ label, className, ...p }: ComponentProps<"input"> & { label: ReactNode }) {
  return (
    <label className={cn("inline-flex items-center gap-2 text-sm text-ink", className)}>
      <input type="checkbox" {...p} className="h-4 w-4 rounded border-line accent-brand-600" />
      {label}
    </label>
  );
}
/** Label + control + optional hint. Wrap every input in a Field. */
export function Field({ label, hint, required, className, children }: { label: ReactNode; hint?: ReactNode; required?: boolean; className?: string; children: ReactNode }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1 block text-[13px] font-medium text-ink">{label}{required && <span className="text-red-500"> *</span>}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}
/** Responsive grid for form fields: <FormGrid cols={2}>…</FormGrid> */
export function FormGrid({ cols = 2, className, children }: { cols?: 1 | 2 | 3; className?: string; children: ReactNode }) {
  return <div className={cn("grid gap-4", cols === 2 && "sm:grid-cols-2", cols === 3 && "sm:grid-cols-2 lg:grid-cols-3", className)}>{children}</div>;
}

// ── Layout ──
export function PageHeader({ title, description, actions, back }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back && <Link href={back.href} className="mb-1 inline-block text-[13px] text-muted hover:text-brand-700">← {back.label}</Link>}
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
export function Card({ className, children, ...p }: ComponentProps<"div">) {
  return <div {...p} className={cn("rounded-xl border border-line bg-white shadow-card", className)}>{children}</div>;
}
/** Card with a title row. `padded={false}` lets a table go edge to edge. */
export function Section({ title, description, actions, padded = true, className, children }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; padded?: boolean; className?: string; children: ReactNode }) {
  return (
    <Card className={className}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
            {description && <p className="text-[13px] text-muted">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={padded ? "p-5" : ""}>{children}</div>
    </Card>
  );
}
export function StatCard({ label, value, hint, icon, tone = "brand", href }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: Tone; href?: string }) {
  const body = (
    <Card className={cn("flex items-start justify-between gap-3 p-4", href && "transition-shadow hover:shadow-md")}>
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-muted">{label}</div>
        <div className="mt-1 break-words text-[22px] leading-tight font-semibold tracking-tight text-ink tabular-nums">{value}</div>
        {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
      </div>
      {icon && <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-lg [&>svg]:h-5 [&>svg]:w-5", toneSoft[tone])}>{icon}</div>}
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

// ── Badge ──
export type Tone = "brand" | "green" | "red" | "amber" | "blue" | "gray" | "purple";
const toneSoft: Record<Tone, string> = {
  brand: "bg-brand-50 text-brand-700", green: "bg-emerald-50 text-emerald-700", red: "bg-red-50 text-red-700", amber: "bg-amber-50 text-amber-700",
  blue: "bg-sky-50 text-sky-700", gray: "bg-slate-100 text-slate-600", purple: "bg-violet-50 text-violet-700",
};
export function Badge({ tone = "gray", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", toneSoft[tone], className)}>{children}</span>;
}
const STATUS_TONE: Record<string, Tone> = {
  ACTIVE: "green", APPROVED: "green", PAID: "green", PRESENT: "green", COMPLETED: "green", DONE: "green", HIRED: "green", OPEN: "green", RESOLVED: "green", REIMBURSED: "green", SUCCESS: "green", SENT: "green", AVAILABLE: "green",
  PENDING: "amber", DRAFT: "amber", PROBATION: "amber", LATE: "amber", HALF_DAY: "amber", ON_HOLD: "amber", NOTICE_PERIOD: "amber", IN_PROGRESS: "amber", TRIAL: "amber", PENDING_SELF: "amber", PENDING_MANAGER: "amber", IN_REPAIR: "amber", SCREENING: "amber", MEDIUM: "amber",
  REJECTED: "red", ABSENT: "red", TERMINATED: "red", CANCELLED: "red", FAILED: "red", SUSPENDED: "red", EXPIRED: "red", URGENT: "red", HIGH: "red", NO_SHOW: "red",
  ON_LEAVE: "blue", INTERVIEW: "blue", SCHEDULED: "blue", ASSIGNED: "blue", APPLIED: "blue", LOGGED: "blue", NOT_STARTED: "blue",
  OFFER: "purple", HOLIDAY: "purple",
};
/** Coloured badge for any status enum value, e.g. <StatusBadge status={leave.status} /> */
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const text = label ?? status.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
  return <Badge tone={STATUS_TONE[status] ?? "gray"}>{text}</Badge>;
}

// ── Table ──
export function Table({ className, children }: { className?: string; children: ReactNode }) {
  return <div className="overflow-x-auto"><table className={cn("w-full border-collapse text-left text-sm", className)}>{children}</table></div>;
}
export const THead = ({ children }: { children: ReactNode }) => <thead className="border-b border-line bg-canvas/60 text-xs font-medium uppercase tracking-wide text-muted">{children}</thead>;
export const TBody = ({ children }: { children: ReactNode }) => <tbody className="divide-y divide-line">{children}</tbody>;
export const TR = ({ className, children }: { className?: string; children: ReactNode }) => <tr className={cn("hover:bg-canvas/50", className)}>{children}</tr>;
export const TH = ({ className, children }: { className?: string; children?: ReactNode }) => <th className={cn("px-4 py-2.5 font-medium whitespace-nowrap", className)}>{children}</th>;
export const TD = ({ className, children, colSpan }: { className?: string; children?: ReactNode; colSpan?: number }) => <td colSpan={colSpan} className={cn("px-4 py-3 align-middle", className)}>{children}</td>;

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && <div className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-600 [&>svg]:h-6 [&>svg]:w-6">{icon}</div>}
      <div className="text-[15px] font-semibold text-ink">{title}</div>
      {description && <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ── Avatar / person ──
const AV = ["bg-brand-100 text-brand-800", "bg-sky-100 text-sky-800", "bg-amber-100 text-amber-800", "bg-violet-100 text-violet-800", "bg-rose-100 text-rose-800", "bg-teal-100 text-teal-800"];
export function Avatar({ name, src, size = 32, className }: { name: string; src?: string | null; size?: number; className?: string }) {
  const tone = AV[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length];
  if (src) return <img src={src} alt="" width={size} height={size} className={cn("shrink-0 rounded-full object-cover", className)} style={{ width: size, height: size }} />;
  return <span className={cn("inline-grid shrink-0 place-items-center rounded-full font-semibold", tone, className)} style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38) }}>{initials(name)}</span>;
}
/** Avatar + name + secondary line; links to the profile when `href` is given. */
export function Person({ name, sub, src, href, size = 32 }: { name: string; sub?: ReactNode; src?: string | null; href?: string; size?: number }) {
  const inner = (
    <span className="flex min-w-0 items-center gap-2.5">
      <Avatar name={name} src={src} size={size} />
      <span className="min-w-0">
        <span className="block truncate font-medium text-ink">{name}</span>
        {sub && <span className="block truncate text-xs text-muted">{sub}</span>}
      </span>
    </span>
  );
  return href ? <Link href={href} className="hover:[&_span.font-medium]:text-brand-700">{inner}</Link> : inner;
}

// ── Tabs (URL driven) ──
/**
 * Server-rendered tabs: each tab is a link. Typical use:
 *   const tab = (await searchParams).tab ?? "mine";
 *   <Tabs base="/leave" active={tab} tabs={[{ key: "mine", label: "My leave" }, { key: "team", label: "Team", count: 3 }]} />
 */
export function Tabs({ base, active, tabs, param = "tab", keep }: { base: string; active: string; tabs: { key: string; label: string; count?: number }[]; param?: string; keep?: Record<string, string | undefined> }) {
  return (
    <div className="no-print mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => {
        const q = new URLSearchParams();
        Object.entries(keep ?? {}).forEach(([k, v]) => v && q.set(k, v));
        q.set(param, t.key);
        return (
          <Link key={t.key} href={`${base}?${q}`} className={cn("-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap", active === t.key ? "border-brand-600 text-brand-700" : "border-transparent text-muted hover:text-ink")}>
            {t.label}
            {t.count ? <span className="rounded-full bg-brand-600 px-1.5 text-[11px] leading-[18px] text-white">{t.count}</span> : null}
          </Link>
        );
      })}
    </div>
  );
}

/** Definition list for profile-style read-only data. */
export function DL({ items, cols = 2 }: { items: { label: string; value: ReactNode }[]; cols?: 1 | 2 | 3 }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-4", cols === 2 && "sm:grid-cols-2", cols === 3 && "sm:grid-cols-2 lg:grid-cols-3")}>
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-xs font-medium text-muted">{i.label}</dt>
          <dd className="mt-0.5 break-words text-sm text-ink">{i.value === null || i.value === undefined || i.value === "" ? "—" : i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
/** Simple progress bar (0-100). */
export function Progress({ value, tone = "brand" }: { value: number; tone?: "brand" | "amber" | "red" }) {
  const c = tone === "brand" ? "bg-brand-500" : tone === "amber" ? "bg-amber-500" : "bg-red-500";
  return <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"><div className={cn("h-full rounded-full", c)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;
}
/** GET filter bar: wrap inputs/selects (with name=) — submitting updates the URL query. */
export function FilterBar({ children, action }: { children: ReactNode; action?: string }) {
  return <form method="get" action={action} className="no-print mb-4 flex flex-wrap items-end gap-2">{children}</form>;
}
