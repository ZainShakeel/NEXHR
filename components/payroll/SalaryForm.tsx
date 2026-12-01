"use client";
import { useMemo, useState } from "react";
import { Button, Field, FormGrid, Input, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/ui/client";
import { saveSalary } from "@/app/(app)/payroll/actions";

export interface SalaryComponentOption { id: string; name: string; code: string; type: "EARNING" | "DEDUCTION"; calcType: string; defaultValue: number }

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const toNum = (v: string) => { const n = Number(v.replace(/,/g, "")); return isNaN(n) ? 0 : n; };
const fmt = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);

/** Default amount of a component for a given basic salary (percent-of-basic or fixed). */
export function defaultAmount(c: SalaryComponentOption, basic: number): number {
  if (!(c.defaultValue > 0)) return 0;
  return r2(c.calcType === "PERCENT_OF_BASIC" ? (basic * c.defaultValue) / 100 : c.defaultValue);
}

/**
 * Set / revise salary form. Percent-of-basic components follow the basic salary while "auto-calculate" is on;
 * "Apply defaults" resets every component to the company default.
 */
export function SalaryForm({ employeeId, components, initialBasic, initialLines, effectiveFrom, minDate, currency, isRevision }: {
  employeeId: string; components: SalaryComponentOption[]; initialBasic: number | null; initialLines: Record<string, number> | null;
  effectiveFrom: string; minDate?: string; currency: string; isRevision: boolean;
}) {
  const [basic, setBasic] = useState(initialBasic ? String(initialBasic) : "");
  const [auto, setAuto] = useState(!isRevision);
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(components.map((c) => {
      const v = initialLines ? initialLines[c.id] ?? 0 : defaultAmount(c, initialBasic ?? 0);
      return [c.id, v > 0 ? String(v) : ""];
    })));

  const applyDefaults = (basicValue: number, onlyPercent: boolean) => setAmounts((prev) => {
    const next = { ...prev };
    for (const c of components) {
      if (onlyPercent && c.calcType !== "PERCENT_OF_BASIC") continue;
      if (onlyPercent && !(c.defaultValue > 0)) continue;
      const v = defaultAmount(c, basicValue);
      next[c.id] = v > 0 ? String(v) : "";
    }
    return next;
  });
  const onBasic = (v: string) => { setBasic(v); if (auto) applyDefaults(toNum(v), true); };

  const totals = useMemo(() => {
    const b = toNum(basic);
    let earn = 0, ded = 0;
    for (const c of components) { const a = toNum(amounts[c.id] ?? ""); if (c.type === "EARNING") earn += a; else ded += a; }
    return { gross: r2(b + earn), deductions: r2(ded) };
  }, [basic, amounts, components]);

  const earnings = components.filter((c) => c.type === "EARNING");
  const deductions = components.filter((c) => c.type === "DEDUCTION");
  const row = (c: SalaryComponentOption) => (
    <Field key={c.id} label={c.name} hint={c.defaultValue > 0 ? (c.calcType === "PERCENT_OF_BASIC" ? `Default: ${c.defaultValue}% of basic` : `Default: ${fmt(c.defaultValue)}`) : undefined}>
      <Input name={`comp_${c.id}`} type="number" min={0} step="0.01" inputMode="decimal" placeholder="0" value={amounts[c.id] ?? ""}
        onChange={(e) => setAmounts((p) => ({ ...p, [c.id]: e.target.value }))} />
    </Field>
  );

  return (
    <ActionForm action={saveSalary} submitLabel={isRevision ? "Save revision" : "Save salary"} resetOnSuccess={false}>
      <input type="hidden" name="employeeId" value={employeeId} />
      <FormGrid>
        <Field label={`Basic salary (${currency} / month)`} required>
          <Input name="basic" type="number" min={1} step="0.01" inputMode="decimal" required value={basic} onChange={(e) => onBasic(e.target.value)} />
        </Field>
        <Field label="Effective from" required hint="Used from the payroll month that contains this date">
          <Input name="effectiveFrom" type="date" required defaultValue={effectiveFrom} min={minDate} />
        </Field>
      </FormGrid>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-canvas px-3 py-2">
        <label className="inline-flex items-center gap-2 text-[13px] text-ink">
          <input type="checkbox" className="h-4 w-4 rounded border-line accent-brand-600" checked={auto}
            onChange={(e) => { setAuto(e.target.checked); if (e.target.checked) applyDefaults(toNum(basic), true); }} />
          Recalculate percentage allowances when basic changes
        </label>
        <Button type="button" variant="outline" size="sm" onClick={() => applyDefaults(toNum(basic), false)}>Apply defaults</Button>
      </div>

      {components.length === 0 ? (
        <p className="text-[13px] text-muted">No active salary components. Add allowances and deductions in Settings → Payroll &amp; tax.</p>
      ) : (
        <>
          {earnings.length > 0 && (<div><div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Allowances (monthly)</div><FormGrid>{earnings.map(row)}</FormGrid></div>)}
          {deductions.length > 0 && (<div><div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Recurring deductions (monthly)</div><FormGrid>{deductions.map(row)}</FormGrid></div>)}
        </>
      )}

      <div className="grid grid-cols-2 gap-3 rounded-lg border border-line p-3">
        <div><div className="text-xs text-muted">Monthly gross</div><div className="text-lg font-semibold tabular-nums text-ink">{currency} {fmt(totals.gross)}</div></div>
        <div><div className="text-xs text-muted">Recurring deductions</div><div className="text-lg font-semibold tabular-nums text-ink">{currency} {fmt(totals.deductions)}</div></div>
      </div>
      <Field label="Note"><Textarea name="note" rows={2} maxLength={300} placeholder={isRevision ? "e.g. Annual increment" : "e.g. Initial salary"} /></Field>
    </ActionForm>
  );
}
