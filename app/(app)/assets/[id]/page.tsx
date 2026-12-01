import { notFound } from "next/navigation";
import { History } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { dayOf, fmtDate, fmtDateTime, today, ymd } from "@/lib/dates";
import { fullName, money } from "@/lib/format";
import { ASSIGNABLE } from "@/lib/assets";
import { Badge, Button, DL, EmptyState, PageHeader, Person, Section, StatusBadge } from "@/components/ui";
import { ActionButton, Modal } from "@/components/ui/client";
import { AssetFlowButton, AssetForm } from "@/components/assets/AssetParts";
import { EmployeeOptionsProvider } from "@/components/assets/EmployeeOptions";
import { deleteAsset, restoreAsset, retireAsset, sendToRepair } from "../actions";

export const metadata = { title: "Asset" };

export default async function AssetPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireAdmin();
  const { id } = await params;
  const asset = await db.asset.findFirst({
    where: { id, companyId: s.companyId },
    include: {
      assignedTo: { select: { id: true, firstName: true, lastName: true, code: true } },
      assignments: { orderBy: { assignedAt: "desc" }, include: { employee: { select: { id: true, firstName: true, lastName: true, code: true } } } },
    },
  });
  if (!asset) notFound();
  const tz = s.company.timezone, cur = s.company.currency;
  const employees = asset.status === "AVAILABLE"
    ? await db.employee.findMany({ where: { companyId: s.companyId, status: { in: [...ASSIGNABLE] } }, select: { id: true, firstName: true, lastName: true, code: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }] })
    : [];
  const holder = asset.assignedTo ? fullName(asset.assignedTo) : null;
  const neverAssigned = asset.assignments.length === 0;

  return (
    <EmployeeOptionsProvider employees={employees.map((e) => ({ id: e.id, label: `${fullName(e)} (${e.code})` }))}>
      <PageHeader back={{ href: "/assets?tab=inventory", label: "Inventory" }}
        title={<span className="flex flex-wrap items-center gap-2.5">{asset.name}<StatusBadge status={asset.status} /></span>}
        description={`${asset.tag} · ${asset.category}`}
        actions={
          <>
            <AssetFlowButton asset={asset} holder={holder} primary />
            <Modal trigger={<Button variant="outline">Edit</Button>} title="Edit asset" size="lg">
              <AssetForm asset={asset} currency={cur} maxDate={ymd(today(tz))} />
            </Modal>
            {asset.status === "AVAILABLE" && <ActionButton action={sendToRepair.bind(null, asset.id)} size="md" confirm="Send this asset for repair?">Send to repair</ActionButton>}
            {(asset.status === "AVAILABLE" || asset.status === "IN_REPAIR") && <ActionButton action={retireAsset.bind(null, asset.id)} size="md" confirm="Retire this asset? It will no longer be available for assignment.">Retire</ActionButton>}
            {asset.status === "RETIRED" && <ActionButton action={restoreAsset.bind(null, asset.id)} size="md" confirm="Restore this asset to available stock?">Restore</ActionButton>}
            {neverAssigned && asset.status !== "ASSIGNED" && <ActionButton action={deleteAsset.bind(null, asset.id)} size="md" variant="danger" confirm={`Permanently delete ${asset.tag}? This cannot be undone.`}>Delete</ActionButton>}
          </>
        } />

      <div className="grid gap-5 lg:grid-cols-5">
        <Section title="Details" className="lg:col-span-3">
          <DL cols={2} items={[
            { label: "Asset tag", value: <span className="font-mono">{asset.tag}</span> },
            { label: "Category", value: asset.category },
            { label: "Serial number", value: asset.serialNumber },
            { label: "Condition", value: asset.condition },
            { label: "Purchase date", value: asset.purchaseDate ? fmtDate(asset.purchaseDate) : null },
            { label: "Cost", value: asset.cost != null ? money(asset.cost, cur) : null },
            { label: "Currently with", value: asset.assignedTo ? <Person name={holder!} sub={asset.assignedTo.code} size={28} href={`/people/${asset.assignedTo.id}`} /> : "Nobody" },
            { label: "Added on", value: fmtDate(dayOf(asset.createdAt, tz)) },
          ]} />
          {asset.notes && <div className="mt-5 border-t border-line pt-4"><div className="text-xs font-medium text-muted">Notes</div><p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{asset.notes}</p></div>}
          {!neverAssigned && <p className="mt-5 text-xs text-muted">This asset has an assignment history, so it can be retired but not deleted.</p>}
        </Section>

        <Section title="Assignment history" description={neverAssigned ? undefined : `${asset.assignments.length} assignment${asset.assignments.length === 1 ? "" : "s"}`} className="lg:col-span-2" padded={!neverAssigned}>
          {neverAssigned ? (
            <EmptyState icon={<History />} title="Never assigned" description="Each time this asset is handed to an employee and returned, it is recorded here." />
          ) : (
            <ol className="px-5 py-4">
              {asset.assignments.map((h, i) => (
                <li key={h.id} className="relative flex gap-3 pb-5 last:pb-0">
                  {i < asset.assignments.length - 1 && <span className="absolute left-[5px] top-4 h-full w-px bg-line" />}
                  <span className={`relative mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full border-2 ${h.returnedAt ? "border-slate-300 bg-white" : "border-brand-600 bg-brand-600"}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-ink">{fullName(h.employee)}</span>
                      <span className="text-xs text-muted">{h.employee.code}</span>
                      {!h.returnedAt && <Badge tone="blue">Current holder</Badge>}
                    </div>
                    <div className="mt-0.5 text-[13px] text-muted">
                      Assigned {fmtDateTime(h.assignedAt, tz)}
                      {h.returnedAt && <> · returned {fmtDateTime(h.returnedAt, tz)}</>}
                    </div>
                    {h.note && <p className="mt-1 whitespace-pre-wrap text-[13px] text-ink">{h.note}</p>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Section>
      </div>
    </EmployeeOptionsProvider>
  );
}
