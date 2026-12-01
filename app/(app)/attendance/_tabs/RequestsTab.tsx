import Link from "next/link";
import type { RequestStatus } from "@prisma/client";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { buttonClass, EmptyState, FilterBar, Section } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/ui/client";
import { REQUEST_TYPES } from "@/lib/attendance/ui";
import { RequestsTable, type SP } from "./shared";

const PAGE = 25;
const STATUSES: RequestStatus[] = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"];

/** All regularisation requests of the company (admin). */
export async function RequestsTab({ s, sp }: { s: Session; sp: SP }) {
  const status = sp.status === "ALL" ? null : STATUSES.find((x) => x === sp.status) ?? "PENDING";
  const type = REQUEST_TYPES.find((t) => t.value === sp.type)?.value;
  const where = { companyId: s.companyId, ...(status ? { status } : {}), ...(type ? { type } : {}) };
  const total = await db.attendanceRequest.count({ where });
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const rows = await db.attendanceRequest.findMany({
    where,
    include: { employee: { select: { id: true, firstName: true, lastName: true, code: true, department: { select: { name: true } } } } },
    orderBy: { createdAt: status === "PENDING" ? "asc" : "desc" }, skip: (page - 1) * PAGE, take: PAGE,
  });
  const href = (p: number) => `/attendance?${new URLSearchParams({ tab: "requests", status: sp.status ?? "PENDING", ...(type ? { type } : {}), page: String(p) })}`;

  return (
    <div>
      <FilterBar>
        <input type="hidden" name="tab" value="requests" />
        <AutoSubmitSelect name="status" defaultValue={status ?? "ALL"} aria-label="Status">
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="ALL">All statuses</option>
        </AutoSubmitSelect>
        <AutoSubmitSelect name="type" defaultValue={type ?? ""} aria-label="Type">
          <option value="">All types</option>
          {REQUEST_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </AutoSubmitSelect>
      </FilterBar>
      <Section padded={false} title="Regularisation requests" description={`${total} request${total === 1 ? "" : "s"}. Approving applies the requested times to the attendance record.`}>
        {rows.length === 0
          ? <EmptyState title={status === "PENDING" ? "No pending requests" : "No requests found"} description="Employees raise these from My attendance when a punch is missing or wrong." />
          : <RequestsTable rows={rows} tz={s.company.timezone} mode="decide" />}
        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-line px-5 py-3 text-sm text-muted">
            <span>Page {page} of {pages}</span>
            <div className="flex gap-2">
              {page > 1 && <Link href={href(page - 1)} className={buttonClass("outline", "sm")}>Previous</Link>}
              {page < pages && <Link href={href(page + 1)} className={buttonClass("outline", "sm")}>Next</Link>}
            </div>
          </div>
        )}
      </Section>
    </div>
  );
}
