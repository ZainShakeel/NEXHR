"use client";
import { createContext, useContext, useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/lib/action";
import { cn } from "@/lib/format";
import { useToast } from "@/components/ui/client";

type Option = { value: string; label: string };

/**
 * A <select> that runs a server action as soon as the value changes (status, priority, assignee).
 * `action` receives the new value — bind the record id on the server: action={setTicketStatus.bind(null, id)}.
 */
export function InlineSelect({ action, value, options, confirm, className, label, disabled }: {
  action: (value: string) => Promise<ActionResult>; value: string; options: Option[]; confirm?: string; className?: string; label: string; disabled?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [current, setCurrent] = useState(value);
  const [pending, start] = useTransition();
  useEffect(() => setCurrent(value), [value]);
  return (
    <select
      aria-label={label} value={current} disabled={pending || disabled}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const next = e.target.value;
        if (confirm && !window.confirm(confirm)) return;
        setCurrent(next);
        start(async () => {
          const r = await action(next);
          if (r.ok) { if (r.message) toast(r.message); router.refresh(); }
          else { toast(r.error ?? "Something went wrong", false); setCurrent(value); }
        });
      }}
      className={cn("h-8 max-w-[11rem] rounded-lg border border-line bg-white px-2 pr-7 text-[13px] text-ink focus:border-brand-500 focus:outline-none disabled:opacity-60", className)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

const AssigneeCtx = createContext<Option[]>([]);
/** Provides the list of assignable employees once, so every row's picker can share it. */
export function AssigneeProvider({ employees, children }: { employees: Option[]; children: ReactNode }) {
  return <AssigneeCtx.Provider value={employees}>{children}</AssigneeCtx.Provider>;
}
/** Assignee picker for one ticket (inside an <AssigneeProvider>). */
export function AssignSelect({ action, value, currentName, className, disabled }: {
  action: (value: string) => Promise<ActionResult>; value: string | null; currentName?: string | null; className?: string; disabled?: boolean;
}) {
  const employees = useContext(AssigneeCtx);
  const options: Option[] = [{ value: "", label: "Unassigned" }, ...employees];
  if (value && !employees.some((e) => e.value === value)) options.push({ value, label: currentName ?? "Current assignee" });
  return <InlineSelect action={action} value={value ?? ""} options={options} label="Assignee" className={className} disabled={disabled} />;
}
