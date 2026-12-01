/** Server-safe form fields shared by the Documents & Letters pages. */
import { Checkbox, Field, FormGrid, Input, Select, Textarea } from "@/components/ui";
import { LETTER_PLACEHOLDERS, POLICY_CATEGORIES } from "@/lib/documents";

export type PolicyRow = { id: string; title: string; category: string; description: string | null; body: string | null; fileId: string | null; requiresAck: boolean };

export function PolicyFields({ policy, fileName }: { policy?: PolicyRow; fileName?: string | null }) {
  return (
    <>
      {policy && <input type="hidden" name="id" value={policy.id} />}
      <FormGrid>
        <Field label="Title" required><Input name="title" required maxLength={200} defaultValue={policy?.title} placeholder="e.g. Leave policy" /></Field>
        <Field label="Category" required>
          <Select name="category" defaultValue={policy?.category ?? "Policy"}>
            {POLICY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            {policy && !(POLICY_CATEGORIES as readonly string[]).includes(policy.category) && <option value={policy.category}>{policy.category}</option>}
          </Select>
        </Field>
      </FormGrid>
      <Field label="Short description"><Input name="description" maxLength={300} defaultValue={policy?.description ?? ""} placeholder="One line that tells employees what this is" /></Field>
      <Field label="Document text" hint="Plain text, line breaks are kept. Optional when you attach a file.">
        <Textarea name="body" rows={8} defaultValue={policy?.body ?? ""} />
      </Field>
      <Field label="Attachment" hint={fileName ? `Current file: ${fileName}. Choose a new file to replace it.` : "PDF, Word, Excel or image, up to 5 MB. Visible to all employees."}>
        <Input type="file" name="file" />
      </Field>
      {fileName && <Checkbox name="removeFile" label="Remove the current attachment" />}
      <div><Checkbox name="requiresAck" defaultChecked={policy?.requiresAck} label="Employees must acknowledge that they have read this document" /></div>
    </>
  );
}

export type TemplateRow = { id: string; name: string; body: string };

export function PlaceholderList({ className }: { className?: string }) {
  return (
    <dl className={className}>
      {LETTER_PLACEHOLDERS.map((p) => (
        <div key={p.token} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1">
          <dt><code className="rounded bg-canvas px-1.5 py-0.5 text-[12px] text-brand-800">{p.token}</code></dt>
          <dd className="text-xs text-muted">{p.description}</dd>
        </div>
      ))}
    </dl>
  );
}

export function TemplateFields({ template }: { template?: TemplateRow }) {
  return (
    <>
      {template && <input type="hidden" name="id" value={template.id} />}
      <Field label="Template name" required><Input name="name" required maxLength={120} defaultValue={template?.name} placeholder="e.g. Salary Certificate" /></Field>
      <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
        <Field label="Template text" required hint="Use the placeholders on the right; they are replaced with real data when a letter is issued.">
          <Textarea name="body" required rows={16} className="font-mono text-[13px] leading-relaxed" defaultValue={template?.body} />
        </Field>
        <div>
          <div className="mb-1 text-[13px] font-medium text-ink">Placeholders</div>
          <PlaceholderList className="rounded-lg border border-line px-3 py-2" />
        </div>
      </div>
    </>
  );
}
