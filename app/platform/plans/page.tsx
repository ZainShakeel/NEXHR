import type { Plan } from "@prisma/client";
import { Check, Layers, Pencil, Plus } from "lucide-react";
import { db } from "@/lib/db";
import { requirePlatform } from "@/lib/session";
import { money, num } from "@/lib/format";
import { Badge, Button, Card, Checkbox, EmptyState, Field, FormGrid, Input, PageHeader, Section, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { deletePlan, savePlan } from "../actions";

export const metadata = { title: "Plans" };

function PlanForm({ plan, nextSort }: { plan?: Plan; nextSort: number }) {
  return (
    <ActionForm action={savePlan} submitLabel={plan ? "Save plan" : "Create plan"} resetOnSuccess={!plan}>
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <FormGrid>
        <Field label="Name" required><Input name="name" defaultValue={plan?.name} required maxLength={60} /></Field>
        <Field label="Code" required hint="Used in sign-up links: /register?plan=code"><Input name="code" defaultValue={plan?.code} required maxLength={30} pattern="[A-Za-z0-9_\-]+" title="Letters, digits, dashes and underscores" /></Field>
      </FormGrid>
      <Field label="Description"><Input name="description" defaultValue={plan?.description ?? ""} maxLength={200} /></Field>
      <FormGrid cols={3}>
        <Field label="Monthly price"><Input name="priceMonthly" type="number" min="0" step="0.01" defaultValue={plan?.priceMonthly ?? 0} /></Field>
        <Field label="Yearly price"><Input name="priceYearly" type="number" min="0" step="0.01" defaultValue={plan?.priceYearly ?? 0} /></Field>
        <Field label="Currency"><Input name="currency" defaultValue={plan?.currency ?? "PKR"} maxLength={5} className="uppercase" /></Field>
        <Field label="Employee limit" required><Input name="maxEmployees" type="number" min="1" defaultValue={plan?.maxEmployees ?? 10} required /></Field>
        <Field label="Sort order" hint="Lower comes first"><Input name="sortOrder" type="number" defaultValue={plan?.sortOrder ?? nextSort} /></Field>
      </FormGrid>
      <Field label="Features" hint="One per line. Shown on the pricing page."><Textarea name="features" rows={6} defaultValue={plan?.features.join("\n") ?? ""} /></Field>
      <Checkbox name="isActive" defaultChecked={plan?.isActive ?? true} label="Active (offered on the pricing page and at sign-up)" />
    </ActionForm>
  );
}

export default async function PlansPage() {
  await requirePlatform();
  const plans = await db.plan.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { _count: { select: { companies: true, subscriptions: true } } } });
  const nextSort = plans.reduce((a, p) => Math.max(a, p.sortOrder), 0) + 1;

  return (
    <>
      <PageHeader title="Plans" description="What customers can subscribe to. Active plans appear on the public pricing page."
        actions={<Modal trigger={<Button><Plus className="h-4 w-4" />New plan</Button>} title="New plan" size="lg"><PlanForm nextSort={nextSort} /></Modal>} />

      {plans.length === 0 ? (
        <Section><EmptyState icon={<Layers />} title="No plans yet" description="Create your first plan so new workspaces have an employee limit and the pricing page has something to show." /></Section>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => {
            const inUse = p._count.companies > 0 || p._count.subscriptions > 0;
            return (
              <Card key={p.id} className="flex flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-semibold text-ink">{p.name}</h2>
                    <div className="text-xs text-muted">{p.code} · order {p.sortOrder}</div>
                  </div>
                  {p.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="gray">Inactive</Badge>}
                </div>
                {p.description && <p className="mt-2 text-[13px] text-muted">{p.description}</p>}
                <div className="mt-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <div><span className="text-xl font-semibold tabular-nums text-ink">{p.priceMonthly > 0 ? money(p.priceMonthly, p.currency) : "Free"}</span><span className="text-xs text-muted"> / month</span></div>
                  <div className="text-[13px] text-muted">{p.priceYearly > 0 ? `${money(p.priceYearly, p.currency)} / year` : "No yearly price"}</div>
                </div>
                <div className="mt-3 text-[13px] text-ink">Up to <strong>{num(p.maxEmployees)}</strong> employees</div>
                {p.features.length > 0 ? (
                  <ul className="mt-3 space-y-1.5 text-[13px] text-ink">
                    {p.features.map((f, i) => <li key={i} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />{f}</li>)}
                  </ul>
                ) : <p className="mt-3 text-[13px] text-muted">No features listed.</p>}
                <div className="mt-auto pt-5"><div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                  <span className="text-xs text-muted">{p._count.companies} compan{p._count.companies === 1 ? "y" : "ies"} · {p._count.subscriptions} subscription{p._count.subscriptions === 1 ? "" : "s"}</span>
                  <span className="flex items-center gap-1.5">
                    <Modal trigger={<Button variant="outline" size="sm"><Pencil className="h-3.5 w-3.5" />Edit</Button>} title={`Edit ${p.name}`} size="lg"><PlanForm plan={p} nextSort={nextSort} /></Modal>
                    <ActionButton variant="ghost" action={deletePlan.bind(null, p.id)} confirm={`Delete the ${p.name} plan?`} disabled={inUse} title={inUse ? "In use: move companies off this plan or mark it inactive" : "Delete plan"}>Delete</ActionButton>
                  </span>
                </div></div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
