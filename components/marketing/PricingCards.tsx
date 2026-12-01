"use client";
import Link from "next/link";
import { useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/format";

export interface PricingPlan { code: string; name: string; description: string | null; priceMonthly: number; priceYearly: number; currency: string; maxEmployees: number; features: string[] }

const fmt = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);

/** Plan cards with a monthly / yearly switch. All prices come from the Plan table. */
export function PricingCards({ plans }: { plans: PricingPlan[] }) {
  const hasYearly = plans.some((p) => p.priceYearly > 0);
  const [yearly, setYearly] = useState(false);
  const best = plans.reduce((a, p) => (p.priceMonthly > 0 && p.priceYearly > 0 ? Math.max(a, Math.round((1 - p.priceYearly / (p.priceMonthly * 12)) * 100)) : a), 0);

  return (
    <div>
      {hasYearly && (
        <div className="mb-10 flex flex-col items-center gap-2">
          <div role="group" aria-label="Billing period" className="inline-flex rounded-xl border border-line bg-white p-1">
            {[{ y: false, label: "Monthly" }, { y: true, label: "Yearly" }].map((o) => (
              <button key={o.label} type="button" aria-pressed={yearly === o.y} onClick={() => setYearly(o.y)}
                className={cn("h-10 rounded-lg px-5 text-[15px] font-semibold transition-colors", yearly === o.y ? "bg-brand-600 text-white shadow-sm" : "text-slate-600 hover:text-ink")}>
                {o.label}
              </button>
            ))}
          </div>
          {best > 0 && <p className="text-sm text-muted">Pay yearly and save up to {best}%.</p>}
        </div>
      )}

      <div className={cn("mx-auto grid gap-6", plans.length === 1 && "max-w-md", plans.length === 2 && "max-w-3xl md:grid-cols-2", plans.length === 3 && "md:grid-cols-3", plans.length >= 4 && "sm:grid-cols-2 xl:grid-cols-4")}>
        {plans.map((p) => {
          const useYearly = yearly && p.priceYearly > 0;
          const price = useYearly ? p.priceYearly : p.priceMonthly;
          const free = p.priceMonthly <= 0 && p.priceYearly <= 0;
          const saving = p.priceMonthly > 0 && p.priceYearly > 0 ? Math.round((1 - p.priceYearly / (p.priceMonthly * 12)) * 100) : 0;
          return (
            <article key={p.code} className="flex flex-col rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow hover:shadow-lg sm:p-7">
              <h3 className="text-lg font-semibold text-ink">{p.name}</h3>
              {p.description && <p className="mt-1 text-[15px] text-muted">{p.description}</p>}
              <p className="mt-5 flex flex-wrap items-baseline gap-x-1.5">
                {free ? <span className="text-4xl font-semibold tracking-tight text-ink">Free</span> : (
                  <>
                    <span className="text-sm font-medium text-muted">{p.currency}</span>
                    <span className="text-4xl font-semibold tracking-tight text-ink tabular-nums">{fmt(price)}</span>
                    <span className="text-[15px] text-muted">/ {useYearly ? "year" : "month"}</span>
                  </>
                )}
              </p>
              <p className="mt-1 min-h-5 text-sm text-brand-700">
                {useYearly && saving > 0 ? `Save ${saving}% compared with monthly billing` : yearly && !free && p.priceYearly <= 0 ? "Billed monthly" : ""}
              </p>
              <p className="mt-4 rounded-lg bg-brand-50 px-3 py-2 text-[15px] font-medium text-brand-900">Up to {fmt(p.maxEmployees)} employees</p>
              <ul className="mt-5 flex-1 space-y-2.5 text-[15px] text-ink">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2.5"><Check className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden />{f}</li>
                ))}
              </ul>
              <Link href={`/register?plan=${encodeURIComponent(p.code)}`}
                className="mt-7 inline-flex h-11 items-center justify-center rounded-xl bg-brand-600 px-5 text-[15px] font-semibold text-white shadow-sm hover:bg-brand-700">
                Start free trial<span className="sr-only"> on the {p.name} plan</span>
              </Link>
            </article>
          );
        })}
      </div>
    </div>
  );
}
