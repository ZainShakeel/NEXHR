/** Shared constants for the Documents & Letters module (safe to import from client components). */

export const POLICY_CATEGORIES = ["Policy", "Handbook", "Form", "Guideline", "Other"] as const;

/** Placeholders understood by the letter renderer (lib/documents/render.ts). */
export const LETTER_PLACEHOLDERS: { token: string; description: string }[] = [
  { token: "{{employee.name}}", description: "Full name" },
  { token: "{{employee.firstName}}", description: "First name" },
  { token: "{{employee.code}}", description: "Employee ID" },
  { token: "{{employee.designation}}", description: "Job title" },
  { token: "{{employee.department}}", description: "Department" },
  { token: "{{employee.joinDate}}", description: "Date of joining" },
  { token: "{{employee.exitDate}}", description: "Last working day" },
  { token: "{{employee.confirmationDate}}", description: "Confirmation date" },
  { token: "{{employee.cnic}}", description: "CNIC number" },
  { token: "{{employee.employmentType}}", description: "full-time, part-time, contract …" },
  { token: "{{employee.grossSalary}}", description: "Current monthly gross salary" },
  { token: "{{company.name}}", description: "Company name" },
  { token: "{{company.address}}", description: "Company address" },
  { token: "{{today}}", description: "Date of issue" },
];

/** Employees who are expected to read and acknowledge policies. */
export const WORKING_STATUSES = ["ACTIVE", "PROBATION", "NOTICE_PERIOD"] as const;
