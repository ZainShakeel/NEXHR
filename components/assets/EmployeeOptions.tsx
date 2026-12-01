"use client";
import { createContext, useContext, type ReactNode } from "react";
import { Select } from "@/components/ui";

type Option = { id: string; label: string };
const Ctx = createContext<Option[]>([]);

/** Holds the employee list once per page so every "Assign" dialog can share it. */
export function EmployeeOptionsProvider({ employees, children }: { employees: Option[]; children: ReactNode }) {
  return <Ctx.Provider value={employees}>{children}</Ctx.Provider>;
}

/** <select name="employeeId"> filled from the nearest EmployeeOptionsProvider. */
export function EmployeeSelect({ name = "employeeId" }: { name?: string }) {
  const employees = useContext(Ctx);
  if (employees.length === 0) return <p className="rounded-lg border border-line bg-canvas/60 px-3 py-2 text-[13px] text-muted">There are no active employees to assign this asset to.</p>;
  return (
    <Select name={name} required defaultValue="">
      <option value="" disabled>Select employee…</option>
      {employees.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
    </Select>
  );
}
