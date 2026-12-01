import { Download } from "lucide-react";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { dow, eachDay, monthRange, today, ymd } from "@/lib/dates";
import { cn, num } from "@/lib/format";
import { buttonClass, EmptyState, Section, Select } from "@/components/ui";
import { loadSheet } from "@/lib/attendance/queries";
import { CODE_CELL, hours, monthLabelOf, parseMonth } from "@/lib/attendance/ui";
import { dayTitle, Legend, MonthNav, type SP } from "./shared";

const DOW = ["S", "M", "T", "W", "T", "F", "S"];
const th = "border-b border-line bg-canvas/60 px-1 py-2 text-center text-[11px] font-medium text-muted";

/** Employees × days matrix for a month. `teamIds` is null for admins (whole company). */
export async function SheetTab({ s, sp, teamIds }: { s: Session; sp: SP; teamIds: string[] | null }) {
  const tz = s.company.timezone;
  const { year, month, value } = parseMonth(sp.month, tz);
  const { start, end } = monthRange(year, month);
  const [departments, rows] = await Promise.all([
    db.department.findMany({ where: { companyId: s.companyId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    loadSheet(s.companyId, year, month, { departmentId: sp.dept || undefined, onlyIds: teamIds ?? undefined }),
  ]);
  const days = eachDay(start, end);
  const todayKey = ymd(today(tz));
  const q = new URLSearchParams({ month: value });
  if (sp.dept) q.set("dept", sp.dept);

  return (
    <div>
      <MonthNav tab="sheet" value={value} year={year} month={month} keep={{ dept: sp.dept }}>
        <Select name="dept" defaultValue={sp.dept ?? ""} className="w-48" aria-label="Department">
          <option value="">All departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      </MonthNav>

      <Section padded={false} title={`Attendance sheet — ${monthLabelOf(year, month)}`}
        description={`${rows.length} employee${rows.length === 1 ? "" : "s"}${teamIds ? " in your team" : ""}. Hover a cell for details.`}
        actions={<a href={`/attendance/export/monthly?${q}`} download className={buttonClass("outline", "sm")}><Download className="h-4 w-4" />Export CSV</a>}>
        {rows.length === 0 ? <EmptyState title="No employees for this month" description="Try another month or department." /> : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <th className={cn(th, "sticky left-0 z-10 min-w-44 bg-canvas px-4 text-left text-xs uppercase tracking-wide")}>Employee</th>
                  {days.map((d) => (
                    <th key={ymd(d)} className={cn(th, ymd(d) === todayKey && "bg-brand-50 text-brand-700")}>
                      <div>{DOW[dow(d)]}</div><div className="text-ink">{d.getUTCDate()}</div>
                    </th>
                  ))}
                  {["P", "L", "HD", "A", "LV", "UL", "Hrs"].map((h) => <th key={h} className={cn(th, "px-2 text-xs", h === "P" && "border-l")}>{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-canvas/50">
                    <td className="sticky left-0 z-10 bg-white px-4 py-1.5">
                      <div className="max-w-44 truncate text-[13px] font-medium text-ink">{r.name}</div>
                      <div className="max-w-44 truncate text-[11px] text-muted">{[r.code, r.department].filter(Boolean).join(" · ")}</div>
                    </td>
                    {r.days.map((d) => (
                      <td key={d.ymd} className="p-0.5 text-center">
                        <span title={dayTitle(d, tz)} className={cn("mx-auto grid h-6 w-7 place-items-center rounded text-[10px] font-semibold", CODE_CELL[d.code])}>{d.code === "-" ? "·" : d.code}</span>
                      </td>
                    ))}
                    <td className="border-l border-line px-2 text-center text-[13px] tabular-nums">{num(r.summary.present, 1)}</td>
                    <td className="px-2 text-center text-[13px] tabular-nums text-amber-700">{r.summary.lateCount}</td>
                    <td className="px-2 text-center text-[13px] tabular-nums">{r.summary.halfDays}</td>
                    <td className="px-2 text-center text-[13px] tabular-nums text-red-700">{num(r.summary.absent, 1)}</td>
                    <td className="px-2 text-center text-[13px] tabular-nums">{num(r.summary.paidLeave, 1)}</td>
                    <td className="px-2 text-center text-[13px] tabular-nums">{num(r.summary.unpaidLeave, 1)}</td>
                    <td className="px-2 text-center text-[13px] tabular-nums">{hours(r.summary.workedMinutes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-line px-5 py-3">
          <Legend />
          <p className="mt-2 text-xs text-muted">Totals: P = days present (a half day counts 0.5) · L = late arrivals · HD = half days · A = absent days · LV = paid leave · UL = unpaid leave · Hrs = hours worked.</p>
        </div>
      </Section>
    </div>
  );
}
