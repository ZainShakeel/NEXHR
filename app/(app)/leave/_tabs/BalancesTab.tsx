import Link from "next/link";
import { Download, Scale } from "lucide-react";
import { db } from "@/lib/db";
import { fileUrl } from "@/lib/files";
import { fullName, round2 } from "@/lib/format";
import { availableOf } from "@/lib/leave-balances";
import { Button, buttonClass, EmptyState, FilterBar, Input, LinkButton, Person, Section, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/ui/client";
import { leaveYearLabel } from "@/lib/leave/balances";
import { balanceEmployeeWhere, PAGE_SIZE, pageOf, qs, type LeaveCtx } from "@/lib/leave/queries";
import { Pagination, TypeLabel } from "@/components/leave/bits";
import { AdjustBalanceCell } from "@/components/leave/AdjustBalanceCell";

export async function BalancesTab({ ctx }: { ctx: LeaveCtx }) {
  const { s, sp, admin, startMonth } = ctx;
  if (!admin) return null;
  const requested = Number(sp.year);
  const year = Number.isInteger(requested) && requested >= 2000 && requested <= 2100 ? requested : ctx.year;
  const page = pageOf(sp);
  const where = balanceEmployeeWhere(s.companyId, sp);

  const [types, departments, yearRows, total, employees] = await Promise.all([
    db.leaveType.findMany({ where: { companyId: s.companyId, isActive: true }, orderBy: { name: "asc" } }),
    db.department.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.leaveBalance.findMany({ where: { employee: { companyId: s.companyId } }, distinct: ["year"], select: { year: true } }),
    db.employee.count({ where }),
    db.employee.findMany({
      where, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      select: { id: true, firstName: true, lastName: true, code: true, avatarFileId: true, department: { select: { name: true } } },
    }),
  ]);
  const balances = employees.length
    ? await db.leaveBalance.findMany({ where: { year, employeeId: { in: employees.map((e) => e.id) }, leaveTypeId: { in: types.map((t) => t.id) } } })
    : [];
  const byKey = new Map(balances.map((b) => [`${b.employeeId}|${b.leaveTypeId}`, b]));
  const years = [...new Set([...yearRows.map((y) => y.year), ctx.year, year])].sort((a, b) => b - a);
  const filters = { year: year === ctx.year ? undefined : String(year), dept: sp.dept, q: sp.q };
  const filtered = !!(sp.dept || sp.q);
  const exportQs = qs({ year, dept: sp.dept, q: sp.q });
  const label = leaveYearLabel(year, startMonth);

  return (
    <>
      <FilterBar action="/leave">
        <input type="hidden" name="tab" value="balances" />
        <AutoSubmitSelect name="year" defaultValue={String(year)} aria-label="Leave year">
          {years.map((y) => <option key={y} value={y}>Leave year {leaveYearLabel(y, startMonth)}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="dept" defaultValue={sp.dept ?? ""} aria-label="Department">
          <option value="">All departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </AutoSubmitSelect>
        <Input name="q" defaultValue={sp.q ?? ""} placeholder="Search employee or code" className="w-full sm:w-52" aria-label="Search employee" />
        <Button type="submit" variant="secondary">Filter</Button>
        {filtered && <Link href={`/leave?${qs({ tab: "balances", year: filters.year })}`} className={buttonClass("ghost")}>Clear</Link>}
        <a href={`/leave/balances/export?${exportQs}`} download className={buttonClass("outline", "md", "sm:ml-auto")}><Download className="h-4 w-4" />Export CSV</a>
      </FilterBar>

      <Section title={`Balances - leave year ${label}`} description="Available days (used in brackets). Click a figure to adjust it." padded={false}>
        {types.length === 0 ? (
          <EmptyState icon={<Scale />} title="No leave types yet" description="Create leave types first, then allocate balances."
            action={<LinkButton href="/settings/leave">Set up leave policies</LinkButton>} />
        ) : employees.length === 0 ? (
          <EmptyState icon={<Scale />} title={filtered ? "No employees match these filters" : "No active employees"} />
        ) : (
          <>
            <Table>
              <THead>
                <TR>
                  <TH>Employee</TH>
                  {types.map((t) => <TH key={t.id} className="text-center"><TypeLabel name={t.code} color={t.color} /><span className="sr-only"> {t.name}</span></TH>)}
                </TR>
              </THead>
              <TBody>
                {employees.map((e) => {
                  const name = fullName(e);
                  return (
                    <TR key={e.id}>
                      <TD><Person name={name} sub={e.department?.name ?? e.code} src={fileUrl(e.avatarFileId)} href={`/people/${e.id}`} /></TD>
                      {types.map((t) => {
                        const b = byKey.get(`${e.id}|${t.id}`);
                        return (
                          <TD key={t.id} className="text-center">
                            <AdjustBalanceCell
                              employeeId={e.id} leaveTypeId={t.id} year={year} yearLabel={label} employeeName={name} typeName={t.name} isPaid={t.isPaid}
                              balance={b ? { allocated: round2(b.allocated), extra: round2(b.carried + b.adjusted), used: round2(b.used), available: availableOf(b) } : null}
                            />
                          </TD>
                        );
                      })}
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-4 py-3 text-xs text-muted">
              {types.map((t) => <TypeLabel key={t.id} name={`${t.code} - ${t.name}${t.isPaid ? "" : " (unpaid)"}`} color={t.color} />)}
            </div>
            <Pagination base="/leave" params={{ tab: "balances", ...filters }} page={page} total={total} pageSize={PAGE_SIZE} />
          </>
        )}
      </Section>
    </>
  );
}
