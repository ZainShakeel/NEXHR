import Link from "next/link";
import { Users } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { fmtDate, today, ymd } from "@/lib/dates";
import { fullName, money } from "@/lib/format";
import { Badge, Button, buttonClass, Checkbox, EmptyState, FilterBar, Input, Person, Section, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { Modal } from "@/components/ui/client";
import { SalaryForm, type SalaryComponentOption } from "./SalaryForm";

const PAGE = 25;

/** Admin: every active employee with the current salary; set / revise + revision history. */
export async function SalariesTab({ s, sp }: { s: Session; sp: Record<string, string | undefined> }) {
  const cur = s.company.currency;
  const q = (sp.q ?? "").trim();
  const missing = sp.missing === "1";
  const page = Math.max(1, Number(sp.page) || 1);
  const where: Prisma.EmployeeWhereInput = {
    companyId: s.companyId, status: { in: ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] },
    ...(missing ? { salaryStructures: { none: {} } } : {}),
    ...(q ? { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const [total, employees, comps] = await Promise.all([
    db.employee.count({ where }),
    db.employee.findMany({
      where, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], skip: (page - 1) * PAGE, take: PAGE,
      include: {
        designation: { select: { title: true } }, department: { select: { name: true } },
        salaryStructures: { orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }], include: { lines: { include: { component: { select: { name: true, type: true, sortOrder: true } } } } } },
      },
    }),
    db.salaryComponent.findMany({ where: { companyId: s.companyId, isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  const components: SalaryComponentOption[] = comps.map((c) => ({ id: c.id, name: c.name, code: c.code, type: c.type, calcType: c.calcType, defaultValue: c.defaultValue }));
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const now = today(s.company.timezone);
  const href = (p: number) => {
    const qs = new URLSearchParams({ tab: "salaries" });
    if (q) qs.set("q", q);
    if (missing) qs.set("missing", "1");
    if (p > 1) qs.set("page", String(p));
    return `/payroll?${qs}`;
  };

  return (
    <>
      <FilterBar action="/payroll">
        <input type="hidden" name="tab" value="salaries" />
        <Input name="q" defaultValue={q} placeholder="Search name, code or e-mail" className="w-64 max-w-full" />
        <Checkbox name="missing" value="1" defaultChecked={missing} label="Without salary only" className="h-9" />
        <Button type="submit" variant="outline">Filter</Button>
        {(q || missing) && <Link href="/payroll?tab=salaries" className={buttonClass("ghost")}>Clear</Link>}
      </FilterBar>

      <Section padded={false}>
        {employees.length === 0 ? (
          <EmptyState icon={<Users />} title={q || missing ? "No employees match" : "No active employees"} description={missing && !q ? "Every active employee has a salary structure." : "Try a different search."} />
        ) : (
          <Table>
            <THead><TR><TH>Employee</TH><TH>Department</TH><TH className="text-right">Basic</TH><TH className="text-right">Monthly gross</TH><TH>Effective from</TH><TH /></TR></THead>
            <TBody>
              {employees.map((e) => {
                const current = e.salaryStructures.find((x) => x.isCurrent) ?? e.salaryStructures[0] ?? null;
                const name = fullName(e);
                const initialLines = current ? Object.fromEntries(current.lines.map((l) => [l.componentId, l.amount])) : null;
                return (
                  <TR key={e.id}>
                    <TD><Person name={name} sub={`${e.code}${e.designation ? ` · ${e.designation.title}` : ""}`} href={`/people/${e.id}`} /></TD>
                    <TD className="text-muted">{e.department?.name ?? "—"}</TD>
                    <TD className="text-right tabular-nums">{current ? money(current.basic, cur) : "—"}</TD>
                    <TD className="text-right font-semibold tabular-nums">{current ? money(current.gross, cur) : <Badge tone="amber">Not set</Badge>}</TD>
                    <TD className="whitespace-nowrap text-muted">{current ? fmtDate(current.effectiveFrom) : "—"}</TD>
                    <TD>
                      <div className="flex justify-end gap-2">
                        {e.salaryStructures.length > 0 && (
                          <Modal trigger={<Button variant="ghost" size="sm">History</Button>} title={`Salary history: ${name}`} size="lg">
                            <ol className="space-y-3">
                              {e.salaryStructures.map((st) => (
                                <li key={st.id} className="rounded-lg border border-line p-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="font-medium text-ink">From {fmtDate(st.effectiveFrom)} {st.isCurrent && <Badge tone="green" className="ml-1">Current</Badge>}</div>
                                    <div className="font-semibold tabular-nums">{money(st.gross, cur)} <span className="text-xs font-normal text-muted">gross / month</span></div>
                                  </div>
                                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
                                    <span>Basic {money(st.basic, cur)}</span>
                                    {st.lines.slice().sort((a, b) => a.component.sortOrder - b.component.sortOrder).map((l) => (
                                      <span key={l.id}>{l.component.name} {l.component.type === "DEDUCTION" ? "−" : ""}{money(l.amount, cur)}</span>
                                    ))}
                                  </div>
                                  {st.note && <div className="mt-1.5 text-[13px] text-ink">{st.note}</div>}
                                </li>
                              ))}
                            </ol>
                          </Modal>
                        )}
                        <Modal trigger={<Button variant={current ? "outline" : "primary"} size="sm">{current ? "Revise salary" : "Set salary"}</Button>} title={`${current ? "Revise" : "Set"} salary: ${name}`} description={current ? `Current gross ${money(current.gross, cur)} since ${fmtDate(current.effectiveFrom)}` : `${e.code} · joined ${fmtDate(e.joinDate)}`} size="lg">
                          <SalaryForm employeeId={e.id} components={components} initialBasic={current?.basic ?? null} initialLines={initialLines}
                            effectiveFrom={ymd(current ? now : e.joinDate)} minDate={ymd(e.joinDate)} currency={cur} isRevision={!!current} />
                        </Modal>
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
        {total > PAGE && (
          <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-[13px] text-muted">
            <span>Showing {(page - 1) * PAGE + 1}–{Math.min(total, page * PAGE)} of {total}</span>
            <span className="flex gap-2">
              {page > 1 && <Link href={href(page - 1)} className={buttonClass("outline", "sm")}>Previous</Link>}
              {page < pages && <Link href={href(page + 1)} className={buttonClass("outline", "sm")}>Next</Link>}
            </span>
          </div>
        )}
      </Section>
    </>
  );
}
