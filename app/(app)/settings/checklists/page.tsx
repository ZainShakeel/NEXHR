import { ArrowDown, ArrowUp, ClipboardList, Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { Badge, Button, Checkbox, EmptyState, Field, FormGrid, Input, PageHeader, Section, Select, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { deleteItem, deleteTemplate, moveItem, saveItem, saveTemplate, setDefaultTemplate } from "./actions";

export const metadata = { title: "Checklists" };

const ROLE_LABEL: Record<string, string> = { HR: "HR team", MANAGER: "Manager", EMPLOYEE: "Employee" };
const ROLE_TONE = { HR: "brand", MANAGER: "blue", EMPLOYEE: "purple" } as const;

function ItemFields({ type, item }: { type: string; item?: { id: string; title: string; description: string | null; assigneeRole: string; dueInDays: number } }) {
  return (
    <>
      {item && <input type="hidden" name="id" value={item.id} />}
      <Field label="Title" required><Input name="title" required maxLength={200} defaultValue={item?.title} placeholder="e.g. Issue laptop and access cards" /></Field>
      <Field label="Description"><Textarea name="description" rows={2} maxLength={1000} defaultValue={item?.description ?? ""} /></Field>
      <FormGrid cols={2}>
        <Field label="Responsible" hint="Manager and employee tasks are assigned to the actual person when the checklist is applied.">
          <Select name="assigneeRole" defaultValue={item?.assigneeRole ?? "HR"}>
            <option value="HR">HR team</option><option value="MANAGER">The employee&apos;s manager</option><option value="EMPLOYEE">The employee</option>
          </Select>
        </Field>
        <Field label="Due in (days)" hint={type === "ONBOARDING" ? "Days after the joining date" : "Days before the last working day"}>
          <Input name="dueInDays" type="number" min={0} max={365} step={1} required defaultValue={item?.dueInDays ?? 1} />
        </Field>
      </FormGrid>
    </>
  );
}

export default async function ChecklistsPage() {
  const s = await requireAdmin();
  const templates = await db.checklistTemplate.findMany({
    where: { companyId: s.companyId }, orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    include: { items: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } },
  });
  const newTemplate = (type: "ONBOARDING" | "OFFBOARDING") => (
    <Modal trigger={<Button variant="outline" size="sm"><Plus className="h-3.5 w-3.5" />New {type.toLowerCase()} checklist</Button>} title={`New ${type.toLowerCase()} checklist`}>
      <ActionForm action={saveTemplate} submitLabel="Create checklist">
        <input type="hidden" name="type" value={type} />
        <Field label="Name" required><Input name="name" required maxLength={120} placeholder={type === "ONBOARDING" ? "e.g. Engineering onboarding" : "e.g. Standard offboarding"} /></Field>
        <Checkbox name="isDefault" label={`Use as the default ${type.toLowerCase()} checklist`} />
      </ActionForm>
    </Modal>
  );

  return (
    <>
      <PageHeader title="Checklists" description="Templates for onboarding new hires and offboarding leavers. The default checklist of each type is applied automatically." />
      <div className="space-y-8">
        {(["ONBOARDING", "OFFBOARDING"] as const).map((type) => {
          const list = templates.filter((t) => t.type === type);
          return (
            <div key={type}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-semibold text-ink">{type === "ONBOARDING" ? "Onboarding checklists" : "Offboarding checklists"}</h2>
                  <p className="text-[13px] text-muted">{type === "ONBOARDING" ? "Applied when an employee is created; due dates count forward from the joining date." : "Applied when a separation is approved; due dates count back from the last working day."}</p>
                </div>
                {newTemplate(type)}
              </div>
              {list.length === 0 ? (
                <Section><EmptyState icon={<ClipboardList />} title={`No ${type.toLowerCase()} checklist yet`} description="Create a checklist and add the tasks that should happen every time." action={newTemplate(type)} /></Section>
              ) : (
                <div className="space-y-4">
                  {list.map((t) => (
                    <Section key={t.id} padded={false}
                      title={<span className="flex flex-wrap items-center gap-2">{t.name}{t.isDefault && <Badge tone="green">Default</Badge>}</span>}
                      description={`${t.items.length} item${t.items.length === 1 ? "" : "s"}`}
                      actions={<>
                        {!t.isDefault && <ActionButton action={setDefaultTemplate.bind(null, t.id)} variant="ghost">Make default</ActionButton>}
                        <Modal trigger={<Button variant="ghost" size="icon" title="Rename" aria-label="Rename checklist"><Pencil className="h-4 w-4" /></Button>} title="Edit checklist">
                          <ActionForm action={saveTemplate} submitLabel="Save" resetOnSuccess={false}>
                            <input type="hidden" name="id" value={t.id} />
                            <Field label="Name" required><Input name="name" required maxLength={120} defaultValue={t.name} /></Field>
                            <Checkbox name="isDefault" defaultChecked={t.isDefault} label={`Use as the default ${type.toLowerCase()} checklist`} />
                          </ActionForm>
                        </Modal>
                        <ActionButton action={deleteTemplate.bind(null, t.id)} variant="ghost" size="icon" title="Delete checklist"
                          confirm={`Delete the checklist "${t.name}"?${t.isDefault ? " It is the default, so nothing will be applied automatically until you choose another default." : ""} Tasks already created from it are kept.`}><Trash2 className="h-4 w-4" /></ActionButton>
                        <Modal trigger={<Button size="sm"><Plus className="h-3.5 w-3.5" />Add item</Button>} title="Add checklist item" description={t.name}>
                          <ActionForm action={saveItem} submitLabel="Add item"><input type="hidden" name="templateId" value={t.id} /><ItemFields type={type} /></ActionForm>
                        </Modal>
                      </>}>
                      {t.items.length === 0 ? <EmptyState title="No items yet" description="Add the first task of this checklist." /> : (
                        <ol className="divide-y divide-line">
                          {t.items.map((i, idx) => (
                            <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-canvas text-xs font-semibold text-muted">{idx + 1}</span>
                              <div className="min-w-0 flex-1 basis-56">
                                <div className="text-sm font-medium text-ink">{i.title}</div>
                                {i.description && <div className="text-[13px] text-muted">{i.description}</div>}
                              </div>
                              <Badge tone={ROLE_TONE[i.assigneeRole as keyof typeof ROLE_TONE] ?? "gray"}>{ROLE_LABEL[i.assigneeRole] ?? i.assigneeRole}</Badge>
                              <span className="w-36 text-xs text-muted">
                                {type === "ONBOARDING" ? (i.dueInDays === 0 ? "On the joining date" : `${i.dueInDays} day${i.dueInDays === 1 ? "" : "s"} after joining`)
                                  : (i.dueInDays === 0 ? "On the last working day" : `${i.dueInDays} day${i.dueInDays === 1 ? "" : "s"} before last day`)}
                              </span>
                              <div className="flex items-center gap-0.5">
                                <ActionButton action={moveItem.bind(null, i.id, -1)} variant="ghost" size="icon" title="Move up" disabled={idx === 0}><ArrowUp className="h-4 w-4" /></ActionButton>
                                <ActionButton action={moveItem.bind(null, i.id, 1)} variant="ghost" size="icon" title="Move down" disabled={idx === t.items.length - 1}><ArrowDown className="h-4 w-4" /></ActionButton>
                                <Modal trigger={<Button variant="ghost" size="icon" title="Edit item" aria-label="Edit item"><Pencil className="h-4 w-4" /></Button>} title="Edit checklist item">
                                  <ActionForm action={saveItem} submitLabel="Save" resetOnSuccess={false}><ItemFields type={type} item={i} /></ActionForm>
                                </Modal>
                                <ActionButton action={deleteItem.bind(null, i.id)} variant="ghost" size="icon" title="Remove item" confirm={`Remove "${i.title}" from this checklist?`}><Trash2 className="h-4 w-4" /></ActionButton>
                              </div>
                            </li>
                          ))}
                        </ol>
                      )}
                    </Section>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
