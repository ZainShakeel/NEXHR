/** Shared constants and pure helpers for the Helpdesk module (safe to import from client components). */

export const TICKET_CATEGORIES = ["HR", "PAYROLL", "IT", "ADMIN", "OTHER"] as const;
export const TICKET_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export const TICKET_STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const;

export const CATEGORY_LABEL: Record<string, string> = { HR: "HR", PAYROLL: "Payroll", IT: "IT", ADMIN: "Admin", OTHER: "Other" };
export const STATUS_LABEL: Record<string, string> = { OPEN: "Open", IN_PROGRESS: "In progress", RESOLVED: "Resolved", CLOSED: "Closed" };
export const PRIORITY_LABEL: Record<string, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" };

/** Display reference of a ticket: 12 → "#0012". */
export const ticketRef = (n: number) => `#${String(n).padStart(4, "0")}`;

/** Human duration for resolution times: "45m", "5.5h", "2.3d". */
export function fmtDuration(ms: number | null | undefined): string {
  if (ms == null || !isFinite(ms)) return "—";
  const min = ms / 60_000;
  if (min < 60) return `${Math.max(1, Math.round(min))}m`;
  const h = min / 60;
  if (h < 24) return `${Math.round(h * 10) / 10}h`;
  return `${Math.round((h / 24) * 10) / 10}d`;
}

/** Status / assignment changes are stored in the thread as short notes; this recognises them so they render as events. */
export const isSystemNote = (body: string) =>
  /^(Changed status to [A-Za-z ]+\.|Reopened the ticket\.|Assigned the ticket to .{1,120}\.|Removed the assignee\.|Changed priority to [A-Za-z]+\.)$/.test(body);
