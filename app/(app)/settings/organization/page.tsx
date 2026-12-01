import Link from "next/link";
import { Briefcase, Building2, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { fullName } from "@/lib/format";
import { Badge, Button, Checkbox, EmptyState, Field, FormGrid, Input, PageHeader, Section, Select, Table, TBody, TD, TH, THead, TR, Tabs, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { GeoButton } from "@/components/people/GeoButton";
import { WORKING_STATUSES } from "@/lib/people/constants";
import { deleteBranch, deleteDepartment, deleteDesignation, saveBranch, saveDepartment, saveDesignation } from "./actions";

export const metadata = { title: "Organization" };

const working = { where: { status: { in: [...WORKING_STATUSES] } } };
const editBtn = <Button size="icon" variant="ghost" title="Edit" aria-label="Edit"><Pencil className="h-4 w-4" /></Button>;
const headLink = (n: number, href: string) => (n > 0 ? <Link href={href} className="font-medium text-brand-700 hover:underline">{n}</Link> : <span className="text-muted">0</span>);

export default async function OrganizationPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const tab = ["departments", "designations", "branches"].includes(sp.tab ?? "") ? sp.tab! : "departments";
  return (
    <>
      <PageHeader title="Organization" description="The structure employees are assigned to: departments, designations and branches." />
      <Tabs base="/settings/organization" active={tab} tabs={[{ key: "departments", label: "Departments" }, { key: "designations", label: "Designations" }, { key: "branches", label: "Branches" }]} />
      {tab === "departments" && <Departments companyId={s.companyId} />}
      {tab === "designations" && <Designations companyId={s.companyId} />}
      {tab === "branches" && <Branches companyId={s.companyId} />}
    </>
  );
}

// ───────────────────────────── Departments ─────────────────────────────

async function Departments({ companyId }: { companyId: string }) {
  const [rows, employees] = await Promise.all([
    db.department.findMany({
      where: { companyId }, orderBy: { name: "asc" },
      include: { parent: { select: { name: true } }, head: { select: { id: true, firstName: true, lastName: true } }, _count: { select: { employees: working } } },
    }),
    db.employee.findMany({ where: { companyId, status: { in: [...WORKING_STATUSES] } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true, code: true } }),
  ]);
  type Row = (typeof rows)[number];
  // A department may not be moved under itself or one of its own sub-departments.
  const descendants = (id: string) => {
    const out = new Set<string>([id]);
    for (let grew = true; grew;) { grew = false; for (const d of rows) if (d.parentId && out.has(d.parentId) && !out.has(d.id)) { out.add(d.id); grew = true; } }
    return out;
  };
  const form = (d?: Row) => {
    const blocked = d ? descendants(d.id) : new Set<string>();
    return (
      <ActionForm action={saveDepartment} resetOnSuccess={!d}>
        {d && <input type="hidden" name="id" value={d.id} />}
        <FormGrid>
          <Field label="Name" required><Input name="name" required maxLength={80} defaultValue={d?.name ?? ""} placeholder="e.g. Engineering" /></Field>
          <Field label="Code"><Input name="code" maxLength={20} defaultValue={d?.code ?? ""} placeholder="e.g. ENG" /></Field>
          <Field label="Parent department">
            <Select name="parentId" defaultValue={d?.parentId ?? ""}>
              <option value="">None (top level)</option>
              {rows.filter((x) => !blocked.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </Field>
          <Field label="Department head">
            <Select name="headId" defaultValue={d?.headId ?? ""}>
              <option value="">Not assigned</option>
              {d?.head && !employees.some((e) => e.id === d.head!.id) && <option value={d.head.id}>{fullName(d.head)}</option>}
              {employees.map((e) => <option key={e.id} value={e.id}>{fullName(e)} ({e.code})</option>)}
            </Select>
          </Field>
        </FormGrid>
        <Field label="Description"><Textarea name="description" rows={2} maxLength={300} defaultValue={d?.description ?? ""} /></Field>
      </ActionForm>
    );
  };
  return (
    <Section title="Departments" description={`${rows.length} department${rows.length === 1 ? "" : "s"}`} padded={false}
      actions={<Modal title="Add department" trigger={<Button size="sm"><Plus className="h-3.5 w-3.5" />Add department</Button>}>{form()}</Modal>}>
      {rows.length === 0 ? <EmptyState icon={<Building2 />} title="No departments yet" description="Create departments such as Engineering, Sales or Finance, then assign employees to them." /> : (
        <Table>
          <THead><TR><TH>Department</TH><TH>Code</TH><TH>Parent</TH><TH>Head</TH><TH className="text-right">Headcount</TH><TH /></TR></THead>
          <TBody>
            {rows.map((d) => (
              <TR key={d.id}>
                <TD><div className="font-medium text-ink">{d.name}</div>{d.description && <div className="max-w-xs truncate text-xs text-muted">{d.description}</div>}</TD>
                <TD className="text-muted">{d.code ?? "-"}</TD>
                <TD>{d.parent?.name ?? "-"}</TD>
                <TD className="whitespace-nowrap">{d.head ? <Link href={`/people/${d.head.id}`} className="hover:text-brand-700">{fullName(d.head)}</Link> : "-"}</TD>
                <TD className="text-right tabular-nums">{headLink(d._count.employees, `/people?department=${d.id}`)}</TD>
                <TD>
                  <div className="flex items-center justify-end gap-1">
                    <Modal title="Edit department" trigger={editBtn}>{form(d)}</Modal>
                    <ActionButton action={deleteDepartment.bind(null, d.id)} confirm={`Delete the department "${d.name}"?`} variant="ghost" size="icon" title="Delete"><Trash2 className="h-4 w-4" /></ActionButton>
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Section>
  );
}

// ───────────────────────────── Designations ─────────────────────────────

async function Designations({ companyId }: { companyId: string }) {
  const rows = await db.designation.findMany({ where: { companyId }, orderBy: { title: "asc" }, include: { _count: { select: { employees: working } } } });
  const form = (d?: (typeof rows)[number]) => (
    <ActionForm action={saveDesignation} resetOnSuccess={!d}>
      {d && <input type="hidden" name="id" value={d.id} />}
      <FormGrid>
        <Field label="Title" required><Input name="title" required maxLength={80} defaultValue={d?.title ?? ""} placeholder="e.g. Senior Software Engineer" /></Field>
        <Field label="Grade" hint="Optional pay grade / level"><Input name="grade" maxLength={20} defaultValue={d?.grade ?? ""} placeholder="e.g. G5" /></Field>
      </FormGrid>
      <Field label="Description"><Textarea name="description" rows={2} maxLength={300} defaultValue={d?.description ?? ""} /></Field>
    </ActionForm>
  );
  return (
    <Section title="Designations" description={`${rows.length} designation${rows.length === 1 ? "" : "s"}`} padded={false}
      actions={<Modal title="Add designation" trigger={<Button size="sm"><Plus className="h-3.5 w-3.5" />Add designation</Button>}>{form()}</Modal>}>
      {rows.length === 0 ? <EmptyState icon={<Briefcase />} title="No designations yet" description="Create job titles such as Software Engineer or HR Manager." /> : (
        <Table>
          <THead><TR><TH>Title</TH><TH>Grade</TH><TH className="text-right">Headcount</TH><TH /></TR></THead>
          <TBody>
            {rows.map((d) => (
              <TR key={d.id}>
                <TD><div className="font-medium text-ink">{d.title}</div>{d.description && <div className="max-w-md truncate text-xs text-muted">{d.description}</div>}</TD>
                <TD>{d.grade ? <Badge tone="gray">{d.grade}</Badge> : <span className="text-muted">-</span>}</TD>
                <TD className="text-right tabular-nums">{d._count.employees > 0 ? d._count.employees : <span className="text-muted">0</span>}</TD>
                <TD>
                  <div className="flex items-center justify-end gap-1">
                    <Modal title="Edit designation" trigger={editBtn}>{form(d)}</Modal>
                    <ActionButton action={deleteDesignation.bind(null, d.id)} confirm={`Delete the designation "${d.title}"?`} variant="ghost" size="icon" title="Delete"><Trash2 className="h-4 w-4" /></ActionButton>
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Section>
  );
}

// ───────────────────────────── Branches ─────────────────────────────

async function Branches({ companyId }: { companyId: string }) {
  const rows = await db.branch.findMany({ where: { companyId }, orderBy: [{ isHeadOffice: "desc" }, { name: "asc" }], include: { _count: { select: { employees: working } } } });
  const form = (b?: (typeof rows)[number]) => (
    <ActionForm action={saveBranch} resetOnSuccess={!b}>
      {b && <input type="hidden" name="id" value={b.id} />}
      <FormGrid>
        <Field label="Name" required><Input name="name" required maxLength={80} defaultValue={b?.name ?? ""} placeholder="e.g. Lahore Head Office" /></Field>
        <Field label="City"><Input name="city" maxLength={80} defaultValue={b?.city ?? ""} /></Field>
      </FormGrid>
      <Field label="Address"><Textarea name="address" rows={2} maxLength={300} defaultValue={b?.address ?? ""} /></Field>
      <div className="space-y-3 rounded-lg border border-line bg-canvas/50 p-3">
        <div className="text-[13px] font-medium text-ink">Attendance geofence</div>
        <FormGrid cols={3}>
          <Field label="Latitude"><Input name="latitude" inputMode="decimal" defaultValue={b?.latitude ?? ""} placeholder="31.520370" /></Field>
          <Field label="Longitude"><Input name="longitude" inputMode="decimal" defaultValue={b?.longitude ?? ""} placeholder="74.358749" /></Field>
          <Field label="Radius (metres)"><Input name="radius" type="number" min={20} max={50000} step={1} required defaultValue={b?.radius ?? 200} /></Field>
        </FormGrid>
        <GeoButton />
        <p className="text-xs text-muted">Check-ins are matched against this circle when geofencing is switched on in Attendance settings.</p>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Checkbox name="isHeadOffice" label="Head office" defaultChecked={b?.isHeadOffice ?? false} />
        <Checkbox name="isActive" label="Active" defaultChecked={b?.isActive ?? true} />
      </div>
    </ActionForm>
  );
  return (
    <Section title="Branches" description={`${rows.length} branch${rows.length === 1 ? "" : "es"} / office location${rows.length === 1 ? "" : "s"}`} padded={false}
      actions={<Modal size="lg" title="Add branch" trigger={<Button size="sm"><Plus className="h-3.5 w-3.5" />Add branch</Button>}>{form()}</Modal>}>
      {rows.length === 0 ? <EmptyState icon={<MapPin />} title="No branches yet" description="Add your office locations. Their coordinates are used for geofenced attendance." /> : (
        <Table>
          <THead><TR><TH>Branch</TH><TH>City</TH><TH>Geofence</TH><TH className="text-right">Headcount</TH><TH>Status</TH><TH /></TR></THead>
          <TBody>
            {rows.map((b) => (
              <TR key={b.id}>
                <TD>
                  <div className="flex items-center gap-2 font-medium text-ink">{b.name}{b.isHeadOffice && <Badge tone="brand">Head office</Badge>}</div>
                  {b.address && <div className="max-w-xs truncate text-xs text-muted">{b.address}</div>}
                </TD>
                <TD>{b.city ?? "-"}</TD>
                <TD className="whitespace-nowrap">
                  {b.latitude != null && b.longitude != null ? (
                    <><a href={`https://www.google.com/maps?q=${b.latitude},${b.longitude}`} target="_blank" rel="noreferrer" className="tabular-nums text-brand-700 hover:underline">{b.latitude.toFixed(5)}, {b.longitude.toFixed(5)}</a><span className="text-muted"> · {b.radius} m</span></>
                  ) : <span className="text-muted">Not set</span>}
                </TD>
                <TD className="text-right tabular-nums">{headLink(b._count.employees, `/people?branch=${b.id}`)}</TD>
                <TD><Badge tone={b.isActive ? "green" : "gray"}>{b.isActive ? "Active" : "Inactive"}</Badge></TD>
                <TD>
                  <div className="flex items-center justify-end gap-1">
                    <Modal size="lg" title="Edit branch" trigger={editBtn}>{form(b)}</Modal>
                    <ActionButton action={deleteBranch.bind(null, b.id)} confirm={`Delete the branch "${b.name}"?`} variant="ghost" size="icon" title="Delete"><Trash2 className="h-4 w-4" /></ActionButton>
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Section>
  );
}
