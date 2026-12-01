import Link from "next/link";
import { Boxes, CircleDollarSign, Laptop, PackageCheck, UserCheck, Users, Wrench } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession, type Session } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { dayOf, fmtDate, today, ymd } from "@/lib/dates";
import { fullName, humanize, money, round2 } from "@/lib/format";
import { employeeSearch } from "@/lib/loans";
import { ASSET_CATEGORIES, ASSET_STATUSES, ASSIGNABLE, assetFilter, nextAssetTag } from "@/lib/assets";
import {
  Badge, Button, Card, EmptyState, FilterBar, Input, LinkButton, PageHeader, Person, Section, StatCard, StatusBadge,
  TBody, TD, TH, THead, TR, Table, Tabs, buttonClass,
} from "@/components/ui";
import { AutoSubmitSelect, Modal } from "@/components/ui/client";
import { Pager, paging } from "@/components/loans/Pager";
import { AssetFlowButton, AssetForm } from "@/components/assets/AssetParts";
import { EmployeeOptionsProvider } from "@/components/assets/EmployeeOptions";

export const metadata = { title: "Assets" };

type SP = Record<string, string | undefined>;
type Ctx = { s: Session; sp: SP; cur: string; tz: string };

export default async function AssetsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const tabs = [
    ...(s.employeeId ? [{ key: "mine", label: "My assets" }] : []),
    ...(admin ? [{ key: "inventory", label: "Inventory" }, { key: "assignments", label: "Assignments" }] : []),
  ];
  const description = admin ? "Track company equipment, who has it and what condition it is in." : "Company equipment currently assigned to you.";
  if (tabs.length === 0) {
    return (
      <>
        <PageHeader title="Assets" description={description} />
        <Section><EmptyState icon={<Laptop />} title="No employee profile" description="Your account is not linked to an employee profile, so there are no assets to show." /></Section>
      </>
    );
  }
  const tab = tabs.some((t) => t.key === sp.tab) ? sp.tab! : admin ? "inventory" : tabs[0].key;
  const tz = s.company.timezone, cur = s.company.currency;
  const ctx: Ctx = { s, sp, cur, tz };
  const adminTab = admin && tab !== "mine";
  const [employees, suggestedTag] = adminTab
    ? await Promise.all([
        db.employee.findMany({ where: { companyId: s.companyId, status: { in: [...ASSIGNABLE] } }, select: { id: true, firstName: true, lastName: true, code: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }] }),
        nextAssetTag(s.companyId),
      ])
    : [[], ""];
  const exportQuery = new URLSearchParams(Object.entries({ q: sp.q, status: sp.status, category: sp.category }).filter((e): e is [string, string] => !!e[1])).toString();

  return (
    <EmployeeOptionsProvider employees={employees.map((e) => ({ id: e.id, label: `${fullName(e)} (${e.code})` }))}>
      <PageHeader title="Assets" description={description} actions={adminTab && (
        <>
          {tab === "inventory" && <a href={`/assets/export${exportQuery ? `?${exportQuery}` : ""}`} download className={buttonClass("outline")}>Export CSV</a>}
          <Modal trigger={<Button>Add asset</Button>} title="Add asset" size="lg">
            <AssetForm suggestedTag={suggestedTag} currency={cur} maxDate={ymd(today(tz))} />
          </Modal>
        </>
      )} />
      <Tabs base="/assets" active={tab} tabs={tabs} />
      {tab === "mine" && <MyAssets {...ctx} />}
      {tab === "inventory" && <Inventory {...ctx} />}
      {tab === "assignments" && <Assignments {...ctx} />}
    </EmployeeOptionsProvider>
  );
}

// ── My assets ──
async function MyAssets({ s, tz }: Ctx) {
  const assets = await db.asset.findMany({
    where: { companyId: s.companyId, assignedToId: s.employeeId! },
    include: { assignments: { where: { returnedAt: null, employeeId: s.employeeId! }, orderBy: { assignedAt: "desc" }, take: 1 } },
    orderBy: { name: "asc" },
  });
  return (
    <Section padded={false}>
      {assets.length === 0 ? (
        <EmptyState icon={<Laptop />} title="No assets assigned to you" description="Equipment handed to you by HR - laptop, phone, access card - will be listed here." />
      ) : (
        <Table>
          <THead><TR><TH>Asset</TH><TH>Tag</TH><TH>Category</TH><TH>Serial number</TH><TH>Assigned on</TH><TH>Condition</TH></TR></THead>
          <TBody>
            {assets.map((a) => (
              <TR key={a.id}>
                <TD>
                  <div className="font-medium text-ink">{a.name}</div>
                  {a.assignments[0]?.note && <div className="max-w-[280px] truncate text-xs text-muted" title={a.assignments[0].note}>{a.assignments[0].note}</div>}
                </TD>
                <TD className="whitespace-nowrap font-mono text-[13px]">{a.tag}</TD>
                <TD className="whitespace-nowrap">{a.category}</TD>
                <TD className="whitespace-nowrap">{a.serialNumber || "—"}</TD>
                <TD className="whitespace-nowrap">{a.assignments[0] ? fmtDate(dayOf(a.assignments[0].assignedAt, tz)) : "—"}</TD>
                <TD>{a.condition || "—"}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Section>
  );
}

// ── Inventory (admin) ──
async function Inventory({ s, sp, cur }: Ctx) {
  const where = assetFilter(s.companyId, sp);
  const [total, groups, cats] = await Promise.all([
    db.asset.count({ where }),
    db.asset.groupBy({ by: ["status"], where: { companyId: s.companyId }, _count: { _all: true }, _sum: { cost: true } }),
    db.asset.findMany({ where: { companyId: s.companyId }, distinct: ["category"], select: { category: true }, orderBy: { category: "asc" } }),
  ]);
  const count = (st: string) => groups.find((g) => g.status === st)?._count._all ?? 0;
  const all = groups.reduce((a, g) => a + g._count._all, 0);
  const value = round2(groups.filter((g) => g.status !== "RETIRED").reduce((a, g) => a + (g._sum.cost ?? 0), 0));
  const { page, pages, skip, take } = paging(sp.page, total);
  const assets = await db.asset.findMany({
    where, skip, take, orderBy: [{ tag: "asc" }],
    include: { assignedTo: { select: { id: true, firstName: true, lastName: true, code: true } } },
  });
  const categories = [...new Set([...cats.map((c) => c.category), ...(sp.category ? [sp.category] : [])])].sort();
  const filtered = !!(sp.q || sp.status || sp.category);
  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Total assets" value={all} hint={count("RETIRED") ? `${count("RETIRED")} retired` : undefined} icon={<Boxes />} />
        <StatCard label="Assigned" value={count("ASSIGNED")} icon={<UserCheck />} tone="blue" href="/assets?tab=inventory&status=ASSIGNED" />
        <StatCard label="Available" value={count("AVAILABLE")} icon={<PackageCheck />} tone="green" href="/assets?tab=inventory&status=AVAILABLE" />
        <StatCard label="In repair" value={count("IN_REPAIR")} icon={<Wrench />} tone="amber" href="/assets?tab=inventory&status=IN_REPAIR" />
        <StatCard label="Total value" value={money(value, cur)} hint="Excludes retired assets" icon={<CircleDollarSign />} tone="purple" />
      </div>
      <FilterBar action="/assets">
        <input type="hidden" name="tab" value="inventory" />
        <Input name="q" defaultValue={sp.q ?? ""} placeholder="Search name, tag, serial or holder" className="w-full sm:w-72" />
        <AutoSubmitSelect name="category" defaultValue={sp.category ?? ""}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="status" defaultValue={sp.status ?? ""}>
          <option value="">All statuses</option>
          {ASSET_STATUSES.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}
        </AutoSubmitSelect>
        <Button type="submit" variant="outline">Search</Button>
        {filtered && <Link href="/assets?tab=inventory" className={buttonClass("ghost")}>Clear</Link>}
      </FilterBar>
      <Section padded={false}>
        {assets.length === 0 ? (
          <EmptyState icon={<Laptop />} title={filtered ? "No assets match these filters" : "No assets yet"}
            description={filtered ? "Try a different search or clear the filters." : `Use “Add asset” to start your inventory - for example ${ASSET_CATEGORIES.slice(0, 3).join(", ").toLowerCase()}.`} />
        ) : (
          <>
            <Table>
              <THead><TR><TH>Asset</TH><TH>Tag</TH><TH>Category</TH><TH>Status</TH><TH>Assigned to</TH><TH>Condition</TH><TH className="text-right">Cost</TH><TH /></TR></THead>
              <TBody>
                {assets.map((a) => (
                  <TR key={a.id}>
                    <TD>
                      <Link href={`/assets/${a.id}`} className="font-medium text-ink hover:text-brand-700">{a.name}</Link>
                      {a.serialNumber && <div className="text-xs text-muted">S/N {a.serialNumber}</div>}
                    </TD>
                    <TD className="whitespace-nowrap font-mono text-[13px]">{a.tag}</TD>
                    <TD className="whitespace-nowrap">{a.category}</TD>
                    <TD><StatusBadge status={a.status} /></TD>
                    <TD>{a.assignedTo ? <Person name={fullName(a.assignedTo)} sub={a.assignedTo.code} size={28} href={`/people/${a.assignedTo.id}`} /> : <span className="text-muted">—</span>}</TD>
                    <TD className="whitespace-nowrap">{a.condition || "—"}</TD>
                    <TD className="text-right whitespace-nowrap tabular-nums">{a.cost != null ? money(a.cost, cur) : "—"}</TD>
                    <TD>
                      <div className="flex justify-end gap-2">
                        <AssetFlowButton asset={a} holder={a.assignedTo ? fullName(a.assignedTo) : null} />
                        <LinkButton href={`/assets/${a.id}`} variant="ghost" size="sm">View</LinkButton>
                      </div>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pager base="/assets" params={{ ...sp, tab: "inventory" }} page={page} pages={pages} total={total} />
          </>
        )}
      </Section>
    </>
  );
}

// ── Assignments (admin): who has what ──
async function Assignments({ s, sp, cur, tz }: Ctx) {
  const assets = await db.asset.findMany({
    where: { companyId: s.companyId, assignedToId: { not: null }, assignedTo: employeeSearch(sp.q) },
    include: {
      assignedTo: { select: { id: true, firstName: true, lastName: true, code: true, status: true, exitDate: true, department: { select: { name: true } } } },
      assignments: { where: { returnedAt: null }, orderBy: { assignedAt: "desc" }, take: 1 },
    },
    orderBy: { tag: "asc" },
  });
  type Row = (typeof assets)[number];
  const groups = new Map<string, { emp: NonNullable<Row["assignedTo"]>; items: Row[] }>();
  for (const a of assets) {
    if (!a.assignedTo) continue;
    const g = groups.get(a.assignedTo.id) ?? { emp: a.assignedTo, items: [] };
    g.items.push(a);
    groups.set(a.assignedTo.id, g);
  }
  const leaving = (st: string) => st === "NOTICE_PERIOD" || st === "RESIGNED" || st === "TERMINATED";
  const list = [...groups.values()].sort((a, b) => Number(leaving(b.emp.status)) - Number(leaving(a.emp.status)) || fullName(a.emp).localeCompare(fullName(b.emp)));
  const toClear = list.filter((g) => leaving(g.emp.status)).length;
  return (
    <>
      <FilterBar action="/assets">
        <input type="hidden" name="tab" value="assignments" />
        <Input name="q" defaultValue={sp.q ?? ""} placeholder="Search employee name or code" className="w-full sm:w-64" />
        <Button type="submit" variant="outline">Search</Button>
        {sp.q && <Link href="/assets?tab=assignments" className={buttonClass("ghost")}>Clear</Link>}
      </FilterBar>
      {toClear > 0 && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          {toClear} employee{toClear === 1 ? "" : "s"} leaving or already exited still hold{toClear === 1 ? "s" : ""} company assets. Record the returns to complete their clearance.
        </div>
      )}
      {list.length === 0 ? (
        <Section><EmptyState icon={<Users />} title={sp.q ? "No assignments match this search" : "No assets are assigned"} description={sp.q ? "Try a different name or employee code." : "Assign assets from the Inventory tab to see who holds what."} /></Section>
      ) : (
        <div className="space-y-4">
          {list.map(({ emp, items }) => {
            const name = fullName(emp);
            const worth = round2(items.reduce((a, i) => a + (i.cost ?? 0), 0));
            return (
              <Card key={emp.id}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
                  <Person name={name} sub={`${emp.code}${emp.department ? ` · ${emp.department.name}` : ""}`} href={`/people/${emp.id}`} />
                  <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
                    {leaving(emp.status) && <Badge tone="red">{humanize(emp.status)}{emp.exitDate ? ` · last day ${fmtDate(emp.exitDate)}` : ""} - clearance needed</Badge>}
                    <span>{items.length} asset{items.length === 1 ? "" : "s"}{worth > 0 ? ` · ${money(worth, cur)}` : ""}</span>
                  </div>
                </div>
                <Table>
                  <TBody>
                    {items.map((a) => (
                      <TR key={a.id}>
                        <TD>
                          <Link href={`/assets/${a.id}`} className="font-medium text-ink hover:text-brand-700">{a.name}</Link>
                          <div className="text-xs text-muted">{a.category}{a.serialNumber ? ` · S/N ${a.serialNumber}` : ""}</div>
                        </TD>
                        <TD className="whitespace-nowrap font-mono text-[13px]">{a.tag}</TD>
                        <TD className="whitespace-nowrap text-muted">{a.assignments[0] ? `Since ${fmtDate(dayOf(a.assignments[0].assignedAt, tz))}` : "—"}</TD>
                        <TD className="whitespace-nowrap">{a.condition || "—"}</TD>
                        <TD className="text-right"><AssetFlowButton asset={a} holder={name} /></TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
