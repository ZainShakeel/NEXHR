"use client";
import { useState, useTransition } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button, Field, FormGrid, Input, Select, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/ui/client";
import { issueLetter, previewLetter } from "@/app/(app)/documents/actions";

type Draft = { title: string; body: string; missing: string[]; employeeId: string; templateId: string };

/** Step 1: pick employee + template and render it on the server. Step 2: edit the preview and issue the letter. */
export function IssueLetterForm({ employees, templates }: { employees: { id: string; label: string }[]; templates: { id: string; name: string }[] }) {
  const [employeeId, setEmployeeId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const stale = !!draft && (draft.employeeId !== employeeId || draft.templateId !== templateId);
  const generate = () => {
    if (draft && !stale && !window.confirm("Generate the letter again? Your edits to the preview will be lost.")) return;
    setError(null);
    start(async () => {
      const r = await previewLetter(employeeId, templateId);
      if (!r.ok) { setError(r.error ?? "Could not generate the preview."); return; }
      const d = r.data as { title: string; body: string; missing: string[] };
      setDraft({ ...d, employeeId, templateId });
    });
  };

  return (
    <div className="space-y-4">
      <FormGrid>
        <Field label="Employee" required>
          <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="" disabled>Select an employee</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
          </Select>
        </Field>
        <Field label="Template" required>
          <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            <option value="" disabled>Select a template</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </Field>
      </FormGrid>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant={draft && !stale ? "outline" : "primary"} disabled={pending || !employeeId || !templateId} onClick={generate}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {draft ? "Regenerate preview" : "Generate preview"}
        </Button>
        {!draft && <span className="text-[13px] text-muted">The template is filled in with the employee&apos;s details. You can edit the text before issuing.</span>}
        {stale && <span className="text-[13px] text-amber-700">The selection changed — regenerate the preview before issuing.</span>}
      </div>
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</div>}

      {draft && !stale && (
        <ActionForm action={issueLetter} submitLabel="Issue letter" resetOnSuccess={false} className="space-y-4 border-t border-line pt-4">
          <input type="hidden" name="employeeId" value={draft.employeeId} />
          <input type="hidden" name="templateId" value={draft.templateId} />
          {draft.missing.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
              No data on file for {draft.missing.map((m) => `{{${m}}}`).join(", ")}. The gaps are marked with a blank line (__________) — fill them in below.
            </div>
          )}
          <Field label="Letter title" required><Input name="title" required maxLength={160} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
          <Field label="Letter text" required hint="This is exactly what will be printed. The employee is notified once you issue it.">
            <Textarea name="body" required rows={16} className="font-mono text-[13px] leading-relaxed" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          </Field>
        </ActionForm>
      )}
    </div>
  );
}
