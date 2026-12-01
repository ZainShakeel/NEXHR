import { notFound } from "next/navigation";
import { CheckCircle2, Download, FileText, Pencil } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { fmtDateTime } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { WORKING_STATUSES } from "@/lib/documents";
import { Badge, Button, buttonClass, Card, EmptyState, PageHeader, Person, Progress, Section, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { ActionButton, ActionForm, Modal, PrintButton } from "@/components/ui/client";
import { PolicyFields } from "@/components/documents/parts";
import { acknowledgePolicy, remindPolicy, savePolicy } from "../../actions";

export const metadata = { title: "Company document" };

export default async function PolicyPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession();
  const { id } = await params;
  const admin = isAdmin(s);
  const me = s.employeeId;
  const tz = s.company.timezone;
  const policy = await db.policyDocument.findFirst({ where: { id, companyId: s.companyId } });
  if (!policy) notFound();
  const [file, myAck] = await Promise.all([
    policy.fileId ? db.storedFile.findFirst({ where: { id: policy.fileId, companyId: s.companyId }, select: { id: true, name: true, size: true, mimeType: true } }) : null,
    me ? db.policyAck.findUnique({ where: { policyId_employeeId: { policyId: policy.id, employeeId: me } } }) : null,
  ]);
  const needsMyAck = policy.requiresAck && !!me && !myAck;

  // Acknowledgement report (admins): everyone currently employed, split into done / pending.
  const staff = admin && policy.requiresAck
    ? await db.employee.findMany({
        where: { companyId: s.companyId, status: { in: [...WORKING_STATUSES] } },
        orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
        select: {
          id: true, firstName: true, lastName: true, code: true, avatarFileId: true, department: { select: { name: true } },
          policyAcks: { where: { policyId: policy.id }, select: { ackAt: true } },
        },
      })
    : [];
  const done = staff.filter((e) => e.policyAcks.length > 0);
  const pending = staff.filter((e) => e.policyAcks.length === 0);
  const pct = staff.length ? Math.round((done.length / staff.length) * 100) : 0;
  const viewable = file && /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/.test(file.mimeType);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title={policy.title}
        description={policy.description ?? undefined}
        back={{ href: "/documents?tab=company", label: "Company documents" }}
        actions={
          <>
            {policy.body && <PrintButton label="Print" />}
            {admin && (
              <Modal trigger={<Button variant="outline"><Pencil className="h-4 w-4" />Edit</Button>} title="Edit document" size="lg">
                <ActionForm action={savePolicy} submitLabel="Save changes" resetOnSuccess={false}><PolicyFields policy={policy} fileName={file?.name} /></ActionForm>
              </Modal>
            )}
          </>
        }
      />

      <Card className="print-area mb-5">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3.5 text-[13px] text-muted sm:px-6">
          <Badge tone="brand">{policy.category}</Badge>
          {policy.requiresAck && <Badge tone="amber">Requires acknowledgement</Badge>}
          <span>Published {fmtDateTime(policy.createdAt, tz)}</span>
        </div>
        <div className="px-5 py-5 sm:px-6">
          <h2 className="hidden text-lg font-semibold text-ink print:block">{policy.title}</h2>
          {policy.body
            ? <div className="whitespace-pre-line break-words text-sm leading-relaxed text-ink">{policy.body}</div>
            : !file && <p className="text-sm text-muted">This document has no content yet.</p>}
          {file && (
            <div className="no-print mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-canvas/50 px-4 py-3 first:mt-0">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white text-brand-700 shadow-card"><FileText className="h-[18px] w-[18px]" /></span>
                <div className="min-w-0"><div className="truncate text-sm font-medium text-ink">{file.name}</div><div className="text-xs text-muted">{file.size >= 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`}</div></div>
              </div>
              <div className="flex items-center gap-2">
                {viewable && <a href={`/api/files/${file.id}`} target="_blank" rel="noreferrer" className={buttonClass("outline", "sm")}>View</a>}
                <a href={`/api/files/${file.id}?download`} className={buttonClass("secondary", "sm")}><Download className="h-4 w-4" />Download</a>
              </div>
            </div>
          )}
        </div>
        {policy.requiresAck && me && (
          <div className="no-print flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4 sm:px-6">
            {myAck ? (
              <div className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="h-4 w-4" />You acknowledged this document on {fmtDateTime(myAck.ackAt, tz)}.</div>
            ) : (
              <>
                <p className="text-sm text-ink">By acknowledging you confirm that you have read and understood this document.</p>
                <ActionButton action={acknowledgePolicy.bind(null, policy.id)} variant="primary" size="md">I have read and understood this</ActionButton>
              </>
            )}
          </div>
        )}
      </Card>
      {needsMyAck && <p className="no-print -mt-3 mb-5 text-xs text-muted">Your acknowledgement is recorded with the date and time and is visible to HR.</p>}

      {admin && policy.requiresAck && (
        <Section className="no-print" title="Acknowledgement report" padded={false}
          description={`${done.length} of ${staff.length} employee${staff.length === 1 ? "" : "s"} acknowledged (${pct}%)`}
          actions={pending.length > 0 && <ActionButton action={remindPolicy.bind(null, policy.id)} confirm={`Send a reminder to the ${pending.length} employee(s) who have not acknowledged yet?`}>Send reminder</ActionButton>}>
          {staff.length === 0 ? <EmptyState title="No active employees" description="There is nobody who needs to acknowledge this document." /> : (
            <>
              <div className="px-5 pt-4"><Progress value={pct} tone={pct === 100 ? "brand" : "amber"} /></div>
              <Table>
                <THead><TR><TH>Employee</TH><TH>Department</TH><TH>Status</TH><TH>Acknowledged on</TH></TR></THead>
                <TBody>
                  {[...pending, ...done].map((e) => {
                    const ack = e.policyAcks[0];
                    return (
                      <TR key={e.id}>
                        <TD><Person name={fullName(e)} sub={e.code} src={e.avatarFileId ? `/api/files/${e.avatarFileId}` : null} size={28} /></TD>
                        <TD className="text-muted">{e.department?.name ?? "—"}</TD>
                        <TD>{ack ? <Badge tone="green">Acknowledged</Badge> : <Badge tone="amber">Pending</Badge>}</TD>
                        <TD className="whitespace-nowrap text-muted">{ack ? fmtDateTime(ack.ackAt, tz) : "—"}</TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </>
          )}
        </Section>
      )}
    </div>
  );
}
