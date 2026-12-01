import Link from "next/link";
import { Network } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { getTeamIds, isAdmin } from "@/lib/permissions";
import { fullName } from "@/lib/format";
import { fileUrl } from "@/lib/files";
import { Avatar, Card, EmptyState, FilterBar, PageHeader, buttonClass } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/ui/client";
import { WORKING_STATUSES } from "@/lib/people/constants";

export const metadata = { title: "Org chart" };

/** Classic pure-CSS tree: nested lists joined by borders drawn with pseudo elements. */
const TREE_CSS = `
.org-tree ul { display: flex; justify-content: center; position: relative; margin: 0; padding: 20px 0 0; list-style: none; }
.org-tree li { position: relative; display: flex; flex-direction: column; align-items: center; padding: 20px 8px 0; }
.org-tree li::before, .org-tree li::after { content: ""; position: absolute; top: 0; right: 50%; width: 50%; height: 20px; border-top: 1px solid #cbd5e1; }
.org-tree li::after { right: auto; left: 50%; border-left: 1px solid #cbd5e1; }
.org-tree li:only-child::before, .org-tree li:only-child::after { display: none; }
.org-tree li:only-child { padding-top: 0; }
.org-tree li:first-child::before, .org-tree li:last-child::after { border: 0 none; }
.org-tree li:last-child::before { border-right: 1px solid #cbd5e1; border-radius: 0 6px 0 0; }
.org-tree li:first-child::after { border-radius: 6px 0 0 0; }
.org-tree ul ul::before { content: ""; position: absolute; top: 0; left: 50%; width: 0; height: 20px; border-left: 1px solid #cbd5e1; }
.org-tree > ul { padding-top: 0; gap: 24px; }
.org-tree > ul > li { padding-top: 0; }
.org-tree > ul > li::before, .org-tree > ul > li::after { display: none; }
`;

interface Node { id: string; name: string; title: string | null; department: string | null; src: string | null; children: Node[] }

function Branch({ nodes, me }: { nodes: Node[]; me: string | null }) {
  return (
    <ul>
      {nodes.map((n) => (
        <li key={n.id}>
          <Link href={`/people/${n.id}`} className={`flex w-44 flex-col items-center rounded-xl border bg-white px-3 py-3 text-center shadow-card transition-shadow hover:shadow-md ${n.id === me ? "border-brand-500 ring-2 ring-brand-500/20" : "border-line"}`}>
            <Avatar name={n.name} src={n.src} size={40} />
            <span className="mt-2 block w-full truncate text-[13px] font-semibold text-ink">{n.name}</span>
            <span className="block w-full truncate text-xs text-muted">{n.title ?? "No designation"}</span>
            {n.department && <span className="mt-1 block max-w-full truncate rounded-full bg-canvas px-2 py-0.5 text-[11px] text-muted">{n.department}</span>}
            {n.children.length > 0 && <span className="mt-1.5 text-[11px] font-medium text-brand-700">{n.children.length} direct report{n.children.length > 1 ? "s" : ""}</span>}
          </Link>
          {n.children.length > 0 && <Branch nodes={n.children} me={me} />}
        </li>
      ))}
    </ul>
  );
}

export default async function OrgChartPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const [departments, employees, teamIds] = await Promise.all([
    db.department.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.employee.findMany({
      where: { companyId: s.companyId, status: { in: [...WORKING_STATUSES] }, ...(sp.department ? { departmentId: sp.department } : {}) },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: { id: true, firstName: true, lastName: true, managerId: true, avatarFileId: true, designation: { select: { title: true } }, department: { select: { name: true } } },
    }),
    admin ? Promise.resolve<string[]>([]) : getTeamIds(s),
  ]);

  // Photos are private files: show them only where this viewer is allowed to open them.
  const canSeePhoto = (id: string) => admin || id === s.employeeId || teamIds.includes(id);
  const nodes = new Map<string, Node>(employees.map((e) => [e.id, {
    id: e.id, name: fullName(e), title: e.designation?.title ?? null, department: e.department?.name ?? null,
    src: canSeePhoto(e.id) ? fileUrl(e.avatarFileId) : null, children: [],
  }]));
  // Anyone whose manager is not in the visible set (none, exited, or filtered out) starts a tree.
  const reachesSelf = (id: string) => {
    const seen = new Set<string>([id]);
    for (let cur = employees.find((e) => e.id === id)?.managerId; cur; cur = employees.find((e) => e.id === cur)?.managerId) {
      if (seen.has(cur)) return true;
      seen.add(cur);
    }
    return false;
  };
  const roots: Node[] = [];
  for (const e of employees) {
    const parent = e.managerId ? nodes.get(e.managerId) : undefined;
    if (parent && !reachesSelf(e.id)) parent.children.push(nodes.get(e.id)!);
    else roots.push(nodes.get(e.id)!);
  }
  roots.sort((a, b) => b.children.length - a.children.length);

  return (
    <>
      <PageHeader title="Org chart" description="Who reports to whom. Click a card to open the profile." back={{ href: "/people", label: "Employees" }} />
      <FilterBar>
        <AutoSubmitSelect name="department" defaultValue={sp.department ?? ""} aria-label="Department">
          <option value="">All departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </AutoSubmitSelect>
        {sp.department && <Link href="/people/org-chart" className={buttonClass("ghost")}>Clear</Link>}
        <span className="ml-auto self-center text-[13px] text-muted">{employees.length} active employee{employees.length === 1 ? "" : "s"}</span>
      </FilterBar>
      <Card>
        {employees.length === 0 ? (
          <EmptyState icon={<Network />} title={sp.department ? "No active employees in this department" : "No employees yet"} description="The chart is built from each employee's reporting manager." />
        ) : (
          <div className="overflow-x-auto p-6">
            <style dangerouslySetInnerHTML={{ __html: TREE_CSS }} />
            <div className="org-tree w-max min-w-full"><Branch nodes={roots} me={s.employeeId} /></div>
          </div>
        )}
      </Card>
    </>
  );
}
