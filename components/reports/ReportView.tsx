/** The one layout every report uses: filters, summary figures, charts, tables with CSV export, print support. */
import Link from "next/link";
import { Download, FileSearch } from "lucide-react";
import { Button, EmptyState, Field, FilterBar, Input, LinkButton, PageHeader, Section, Select, StatCard, Table, TBody, TD, TH, THead, TR, buttonClass } from "@/components/ui";
import { PrintButton } from "@/components/ui/client";
import { Chart } from "@/components/charts/Charts";
import { fiscalYearOf, fmtDate, fmtDateTime, monthName, MONTHS } from "@/lib/dates";
import { cn, money, num } from "@/lib/format";
import type { LoadedReport } from "@/lib/reports";
import type { Cell, Column, ReportTable } from "@/lib/reports/types";

const MAX_ROWS = 500;

function show(v: Cell, col: Column, currency: string) {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v !== "number") return v;
  switch (col.fmt) {
    case "money": return money(v, currency);
    case "pct": return `${num(v, 1)}%`;
    case "dec": return num(v, 2);
    default: return num(v, 2);
  }
}
const isNum = (c: Column) => !!c.fmt && c.fmt !== "text";

function ReportTableView({ table, currency, exportHref }: { table: ReportTable; currency: string; exportHref: string }) {
  const rows = table.rows.slice(0, MAX_ROWS);
  return (
    <Section title={table.title} description={table.description} padded={false} className="print-area break-inside-avoid-page"
      actions={table.rows.length > 0 && <a href={exportHref} download className={cn(buttonClass("outline", "sm"), "no-print")}><Download className="h-3.5 w-3.5" />Export CSV</a>}>
      {table.rows.length === 0 ? <EmptyState icon={<FileSearch />} title="Nothing to show" description={table.empty ?? "No data matches these filters."} /> : (
        <>
          <Table>
            <THead><tr>{table.columns.map((c) => <TH key={c.key} className={isNum(c) ? "text-right" : undefined}>{c.label}</TH>)}</tr></THead>
            <TBody>
              {rows.map((r, i) => (
                <TR key={i}>
                  {table.columns.map((c, ci) => (
                    <TD key={c.key} className={cn(isNum(c) && "text-right tabular-nums whitespace-nowrap", ci === 0 && "font-medium text-ink", c.key === "items" && "min-w-64 text-[13px] text-muted")}>
                      {ci === 0 && typeof r._href === "string" ? <Link href={r._href} className="hover:text-brand-700">{show(r[c.key], c, currency)}</Link> : show(r[c.key], c, currency)}
                    </TD>
                  ))}
                </TR>
              ))}
            </TBody>
            {table.totals && (
              <tfoot className="border-t-2 border-line bg-canvas/60 font-semibold text-ink">
                <tr>{table.columns.map((c) => <td key={c.key} className={cn("px-4 py-3", isNum(c) && "text-right tabular-nums whitespace-nowrap")}>{table.totals![c.key] == null ? "" : show(table.totals![c.key], c, currency)}</td>)}</tr>
              </tfoot>
            )}
          </Table>
          {table.rows.length > MAX_ROWS && <p className="border-t border-line px-5 py-3 text-[13px] text-muted">Showing the first {MAX_ROWS} of {num(table.rows.length)} rows. Export the CSV for the full list.</p>}
        </>
      )}
    </Section>
  );
}

export function ReportView({ report, generatedBy }: { report: LoadedReport; generatedBy: string }) {
  const { def, ctx, options, result, values } = report;
  const query = new URLSearchParams(values);
  const exportHref = (key: string) => { const q = new URLSearchParams(query); q.set("table", key); return `/reports/${def.slug}/export?${q}`; };
  const has = (f: string) => def.filters.includes(f as never);

  // Human summary of the applied filters (page description + print header).
  const parts: string[] = [];
  if (has("range")) parts.push(`${fmtDate(ctx.from)} to ${fmtDate(ctx.to)}`);
  if (has("month")) parts.push(`${monthName(ctx.month)} ${ctx.year}`);
  if (has("year")) parts.push(String(ctx.year));
  if (has("fy")) parts.push(`Fiscal year ${fiscalYearOf(ctx.fy, ctx.fiscalStartMonth, ctx.fiscalStartMonth)}`);
  if (ctx.departmentId) parts.push(options.departments.find((d) => d.id === ctx.departmentId)?.name ?? "");
  if (ctx.branchId) parts.push(options.branches.find((b) => b.id === ctx.branchId)?.name ?? "");
  if (ctx.scopeIds) parts.push("Your reporting line");

  return (
    <>
      <PageHeader title={def.title} description={def.description} back={{ href: "/reports", label: "All reports" }} actions={<PrintButton />} />
      <div className="mb-4 hidden text-sm text-muted print:block">
        {ctx.s.company.name}{parts.length ? ` · ${parts.filter(Boolean).join(" · ")}` : ""} · Generated {fmtDateTime(new Date(), ctx.tz)} by {generatedBy}
      </div>

      {def.filters.length > 0 && (
        <FilterBar>
          {has("range") && <>
            <Field label="From"><Input type="date" name="from" defaultValue={values.from} className="w-40" /></Field>
            <Field label="To"><Input type="date" name="to" defaultValue={values.to} className="w-40" /></Field>
          </>}
          {has("month") && <Field label="Month"><Input type="month" name="month" defaultValue={values.month} className="w-44" /></Field>}
          {has("year") && <Field label="Year"><Select name="year" defaultValue={values.year} className="w-28">{[...new Set([ctx.year, ...options.years])].sort((a, b) => b - a).map((y) => <option key={y} value={y}>{y}</option>)}</Select></Field>}
          {has("monthOfYear") && <Field label="Department breakdown for"><Select name="m" defaultValue={values.m ?? ""} className="w-44"><option value="">Latest payroll run</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select></Field>}
          {has("fy") && <Field label="Fiscal year"><Select name="fy" defaultValue={values.fy} className="w-36">{[...new Set([ctx.fy, ...options.years, options.years[0] - 6])].sort((a, b) => b - a).map((y) => <option key={y} value={y}>{fiscalYearOf(y, ctx.fiscalStartMonth, ctx.fiscalStartMonth)}</option>)}</Select></Field>}
          {has("department") && <Field label="Department"><Select name="department" defaultValue={values.department ?? ""} className="w-44"><option value="">All departments</option>{options.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>}
          {has("branch") && <Field label="Branch"><Select name="branch" defaultValue={values.branch ?? ""} className="w-44"><option value="">All branches</option>{options.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>}
          <Button type="submit">Apply</Button>
          <LinkButton href={`/reports/${def.slug}`} variant="ghost">Reset</LinkButton>
        </FilterBar>
      )}
      {ctx.scopeIds && <p className="no-print mb-4 text-[13px] text-muted">You are seeing data for the people who report to you, directly or indirectly.</p>}

      {result.stats.length > 0 && (
        <div className={cn("mb-5 grid grid-cols-2 gap-3", result.stats.length >= 5 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
          {result.stats.map((s) => <StatCard key={s.label} label={s.label} value={s.value} hint={s.hint} />)}
        </div>
      )}
      {result.note && <p className="mb-4 rounded-lg border border-line bg-white px-4 py-2.5 text-[13px] text-muted">{result.note}</p>}

      {result.charts && result.charts.length > 0 && (
        <div className={cn("mb-5 grid gap-4", result.charts.length > 1 && "lg:grid-cols-2")}>
          {result.charts.map((c) => (
            <Section key={c.title} title={c.title} description={c.description} className="break-inside-avoid-page">
              <Chart type={c.type} data={c.data} xKey={c.xKey} series={c.series} />
            </Section>
          ))}
        </div>
      )}

      <div className="space-y-5">
        {result.tables.map((t) => <ReportTableView key={t.key} table={t} currency={ctx.currency} exportHref={exportHref(t.key)} />)}
      </div>
    </>
  );
}
