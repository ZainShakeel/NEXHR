import { Plus, UserPlus } from "lucide-react";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { ymd } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { Button } from "@/components/ui";
import { Modal } from "@/components/ui/client";
import { ACTIVE_STATUSES } from "@/lib/leave/balances";
import { previewLeaveAction, submitLeave, submitLeaveOnBehalf } from "@/app/(app)/leave/actions";
import { ApplyLeaveForm } from "./ApplyLeaveForm";

/**
 * "Apply for leave" (own leave) or, with `onBehalf`, the admin "Apply on behalf" button + modal.
 * Renders nothing when the viewer cannot use it.
 */
export async function ApplyLeaveButton({ s, today, onBehalf = false, variant }: { s: Session; today: Date; onBehalf?: boolean; variant?: "primary" | "outline" }) {
  if (onBehalf ? !isAdmin(s) : !s.employeeId) return null;

  const [types, me, employees] = await Promise.all([
    db.leaveType.findMany({
      where: { companyId: s.companyId, isActive: true }, orderBy: { name: "asc" },
      select: { id: true, name: true, isPaid: true, allowHalfDay: true, requiresAttachment: true, minNoticeDays: true, applicableGender: true },
    }),
    onBehalf ? null : db.employee.findFirst({ where: { id: s.employeeId!, companyId: s.companyId }, select: { gender: true, status: true } }),
    onBehalf
      ? db.employee.findMany({
          where: { companyId: s.companyId, status: { in: ACTIVE_STATUSES } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
          select: { id: true, firstName: true, lastName: true, code: true },
        })
      : null,
  ]);
  if (!onBehalf && (!me || !ACTIVE_STATUSES.includes(me.status))) return null;

  const gender = me?.gender?.toUpperCase();
  const options = types
    .filter((t) => onBehalf || t.applicableGender === "ALL" || !gender || t.applicableGender === gender)
    .map(({ applicableGender: _g, ...t }) => t);

  return (
    <Modal
      trigger={<Button variant={variant ?? (onBehalf ? "outline" : "primary")}>{onBehalf ? <UserPlus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}{onBehalf ? "Apply on behalf" : "Apply for leave"}</Button>}
      title={onBehalf ? "Apply on behalf of an employee" : "Apply for leave"}
      description={onBehalf ? "Notice-period and attachment rules are waived for HR entries." : "Your manager and HR will be notified."}
    >
      <ApplyLeaveForm
        action={onBehalf ? submitLeaveOnBehalf : submitLeave}
        preview={previewLeaveAction}
        types={options}
        employees={employees?.map((e) => ({ id: e.id, label: `${fullName(e)} (${e.code})` }))}
        today={ymd(today)}
      />
    </Modal>
  );
}
