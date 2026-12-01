"use client";
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import { ActionForm } from "@/components/ui/client";
import { calcAnnualTax, validateSlabs, type TaxSlabLike } from "@/lib/payroll/calc";
import { saveTaxSlabs } from "@/app/(app)/settings/payroll/actions";

type Row = { key: number; min: string; max: string; fixed: string; rate: string };
const toNum = (v: string) => { const n = Number(v.replace(/,/g, "").trim() || "0"); return Number.isFinite(n) ? n : NaN; };
const fmt = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);

/** Editable slab table for one fiscal year with live validation and a tax calculator. */
export function TaxSlabEditor({ fiscalYear, initial, currency }: { fiscalYear: string; initial: TaxSlabLike[]; currency: string }) {
  const [rows, setRows] = useState<Row[]>(() => initial.map((r, i) => ({ key: i, min: String(r.minIncome), max: r.maxIncome == null ? "" : String(r.maxIncome), fixed: String(r.fixedTax), rate: String(r.ratePercent) })));
  const [nextKey, setNextKey] = useState(initial.length);
  const [monthly, setMonthly] = useState("150000");

  const parsed: TaxSlabLike[] = useMemo(() => rows.map((r) => ({ minIncome: toNum(r.min), maxIncome: r.max.trim() === "" ? null : toNum(r.max), fixedTax: toNum(r.fixed), ratePercent: toNum(r.rate) })), [rows]);
  const error = useMemo(() => validateSlabs(parsed), [parsed]);
  const annualIncome = Math.max(0, toNum(monthly) || 0) * 12;
  const annualTax = error ? null : calcAnnualTax(annualIncome, parsed);

  const set = (key: number, field: keyof Omit<Row, "key">, value: string) => setRows((p) => p.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  const addRow = () => {
    const last = rows[rows.length - 1];
    setRows((p) => [...p, { key: nextKey, min: last?.max ?? "0", max: "", fixed: "0", rate: "0" }]);
    setNextKey((k) => k + 1);
  };
  const cell = "h-8 text-right tabular-nums";

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
      <ActionForm action={saveTaxSlabs} submitLabel={`Save slabs for ${fiscalYear}`} resetOnSuccess={false}
        footer={<Button type="button" variant="outline" onClick={addRow}><Plus className="h-4 w-4" />Add slab</Button>}>
        <input type="hidden" name="fiscalYear" value={fiscalYear} />
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[620px] border-collapse text-sm">
            <thead className="bg-canvas/60 text-xs font-medium uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2 text-left">#</th>
                <th className="px-3 py-2 text-right">Annual income from</th>
                <th className="px-3 py-2 text-right">To (empty = no limit)</th>
                <th className="px-3 py-2 text-right">Fixed tax</th>
                <th className="px-3 py-2 text-right">Rate % on excess</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-muted">No slabs for {fiscalYear} yet. Add the first slab or copy another fiscal year.</td></tr>}
              {rows.map((r, i) => (
                <tr key={r.key}>
                  <td className="px-3 py-1.5 text-muted">{i + 1}</td>
                  <td className="px-2 py-1.5"><Input name="min" inputMode="decimal" className={cell} value={r.min} onChange={(e) => set(r.key, "min", e.target.value)} aria-label={`Slab ${i + 1} from`} /></td>
                  <td className="px-2 py-1.5"><Input name="max" inputMode="decimal" className={cell} value={r.max} placeholder="No limit" onChange={(e) => set(r.key, "max", e.target.value)} aria-label={`Slab ${i + 1} to`} /></td>
                  <td className="px-2 py-1.5"><Input name="fixed" inputMode="decimal" className={cell} value={r.fixed} onChange={(e) => set(r.key, "fixed", e.target.value)} aria-label={`Slab ${i + 1} fixed tax`} /></td>
                  <td className="px-2 py-1.5"><Input name="rate" inputMode="decimal" className={cell} value={r.rate} onChange={(e) => set(r.key, "rate", e.target.value)} aria-label={`Slab ${i + 1} rate`} /></td>
                  <td className="px-2 py-1.5 text-right">
                    <button type="button" aria-label={`Remove slab ${i + 1}`} className="rounded-md p-1.5 text-muted hover:bg-red-50 hover:text-red-600" onClick={() => setRows((p) => p.filter((x) => x.key !== r.key))}><Trash2 className="h-4 w-4" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {error && rows.length > 0 && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">{error}</p>}
        <p className="text-xs text-muted">Tax for a slab = fixed tax + rate % of the income above the slab&apos;s lower limit. Slabs must start at 0 and each one must begin where the previous one ends.</p>
      </ActionForm>

      <div className="h-fit rounded-xl border border-line bg-canvas/50 p-4">
        <div className="text-[15px] font-semibold text-ink">Tax calculator</div>
        <p className="mb-3 text-[13px] text-muted">Uses the slabs as shown on the left (including unsaved edits).</p>
        <Field label={`Monthly taxable salary (${currency})`}>
          <Input type="number" min={0} step="1000" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} />
        </Field>
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-muted">Annual taxable income</dt><dd className="tabular-nums text-ink">{fmt(annualIncome)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Annual tax</dt><dd className="font-semibold tabular-nums text-ink">{annualTax == null ? "—" : fmt(annualTax)}</dd></div>
          <div className="flex justify-between gap-3 border-t border-line pt-2"><dt className="text-muted">Monthly tax</dt><dd className="text-lg font-semibold tabular-nums text-brand-700">{annualTax == null ? "—" : fmt(Math.round((annualTax / 12) * 100) / 100)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Effective rate</dt><dd className="tabular-nums text-ink">{annualTax == null || annualIncome === 0 ? "—" : `${fmt((annualTax / annualIncome) * 100)}%`}</dd></div>
        </dl>
        {annualTax == null && <p className="mt-3 text-xs text-amber-800">Fix the slab table to see the calculation.</p>}
      </div>
    </div>
  );
}
