import { getSession } from "@/lib/session";
import { csvResponse, toCsv } from "@/lib/format";
import { loadReport } from "@/lib/reports";

export const dynamic = "force-dynamic";

/** CSV export of one table of a report, honouring the same filters (and access rules) as the page. */
export async function GET(req: Request, { params }: { params: Promise<{ report: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (s.company.status === "SUSPENDED" || s.company.status === "CANCELLED") return new Response("Forbidden", { status: 403 });
  const { report } = await params;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const loaded = await loadReport(s, report, sp);
  if (!loaded) return new Response("Not found", { status: 404 });
  const table = loaded.result.tables.find((t) => t.key === sp.table) ?? loaded.result.tables[0];
  if (!table) return new Response("Not found", { status: 404 });
  const rows = [...table.rows, ...(table.totals ? [table.totals] : [])].map((r) => table.columns.map((c) => r[c.key]));
  return csvResponse(`${report}-${table.key}.csv`, toCsv(table.columns.map((c) => c.label), rows));
}
