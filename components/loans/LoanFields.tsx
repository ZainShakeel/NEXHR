"use client";
import { useState } from "react";
import { Field, FormGrid, Input, Select } from "@/components/ui";
import { money, round2 } from "@/lib/format";

type MonthOption = { value: string; label: string };

/**
 * Type / amount / instalments / start-month fields with a live instalment preview.
 * Field names: type, amount, installments, start ("YYYY-MM").
 */
export function LoanFields({ currency, months, defaults, lockType }: {
  currency: string; months: MonthOption[]; lockType?: boolean;
  defaults?: { type?: string; amount?: number; installments?: number; start?: string };
}) {
  const [type, setType] = useState(defaults?.type ?? "LOAN");
  const [amount, setAmount] = useState(defaults?.amount ? String(defaults.amount) : "");
  const [installments, setInstallments] = useState(String(defaults?.installments ?? (type === "ADVANCE" ? 1 : 6)));
  const a = Number(amount), n = Number(installments);
  const valid = a > 0 && Number.isInteger(n) && n >= 1 && n <= 60;
  return (
    <>
      <FormGrid>
        {lockType ? <input type="hidden" name="type" value={type} /> : (
          <Field label="Type" required>
            <Select name="type" value={type} onChange={(e) => { setType(e.target.value); if (e.target.value === "ADVANCE") setInstallments("1"); }}>
              <option value="LOAN">Loan</option>
              <option value="ADVANCE">Salary advance</option>
            </Select>
          </Field>
        )}
        <Field label={`Amount (${currency})`} required>
          <Input name="amount" type="number" min="1" step="0.01" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Instalments" required hint="Monthly salary deductions (1-60)">
          <Input name="installments" type="number" min="1" max="60" step="1" required value={installments} onChange={(e) => setInstallments(e.target.value)} />
        </Field>
        <Field label="Deductions start" required>
          <Select name="start" defaultValue={defaults?.start ?? months[0]?.value}>
            {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </Select>
        </Field>
      </FormGrid>
      <div className="rounded-lg border border-line bg-canvas/60 px-3 py-2.5 text-[13px] text-muted">
        {valid
          ? <>Deducted from salary: <span className="font-semibold text-ink">{money(round2(a / n), currency)}</span> per month for {n} month{n === 1 ? "" : "s"}.</>
          : "Enter an amount and the number of instalments to see the monthly deduction."}
      </div>
    </>
  );
}
