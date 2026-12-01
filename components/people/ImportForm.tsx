"use client";

import { useFormAction } from "@/components/ui/client";
import Link from "next/link";
import { Loader2, Upload } from "lucide-react";
import type { ActionResult } from "@/lib/action";
import { Badge, Button, Field, Input, Section, Table, TBody, TD, TH, THead, TR, buttonClass } from "@/components/ui";

type Row = { line: number; name: string; email: string; ok: boolean; code?: string; message: string };
type Data = { results: Row[]; created: number; failed: number; newDepartments: number; newDesignations: number };

export function ImportForm({ action }: { action: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult> }) {
  const [state, formAction, pending] = useFormAction(action);
  const data = state?.ok ? (state.data as Data) : null;
  return (
    <div className="space-y-5">
      <Section title="Upload CSV" description="Every row is validated; valid rows are imported and the rest are reported below.">
        <form onSubmit={formAction} className="flex flex-wrap items-end gap-3">
          <Field label="CSV file" className="min-w-[240px] flex-1"><Input type="file" name="file" accept=".csv,text/csv" required /></Field>
          <Button type="submit" disabled={pending}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{pending ? "Importing..." : "Validate & import"}</Button>
        </form>
        {state && !state.ok && <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{state.error}</div>}
      </Section>

      {data && (
        <Section padded={false} title="Import result"
          description={`${data.created} created, ${data.failed} skipped${data.newDepartments ? `, ${data.newDepartments} new department(s)` : ""}${data.newDesignations ? `, ${data.newDesignations} new designation(s)` : ""}`}
          actions={data.created > 0 && <Link href="/people" className={buttonClass("outline", "sm")}>View directory</Link>}>
          <Table>
            <THead><TR><TH>Row</TH><TH>Employee</TH><TH>E-mail</TH><TH>Result</TH><TH>Details</TH></TR></THead>
            <TBody>
              {data.results.map((r) => (
                <TR key={r.line}>
                  <TD className="tabular-nums text-muted">{r.line}</TD>
                  <TD className="font-medium text-ink">{r.name}</TD>
                  <TD className="text-muted">{r.email || "-"}</TD>
                  <TD><Badge tone={r.ok ? "green" : "red"}>{r.ok ? "Created" : "Error"}</Badge></TD>
                  <TD className={r.ok ? "text-muted" : "text-red-700"}>{r.ok ? (r.message === "Created" ? `Employee code ${r.code}` : `${r.code}: ${r.message}`) : r.message}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Section>
      )}
    </div>
  );
}
