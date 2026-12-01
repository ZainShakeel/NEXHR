/** Data tabs of the employee profile (server components). Access is decided by <Profile>. */
import Link from "next/link";
import { Download, FileText, Laptop, Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { addDays, fmtDate, fmtMinutes, monthName, monthRange, ymd } from "@/lib/dates";
import { cn, humanize, money, num } from "@/lib/format";
import { fileUrl } from "@/lib/files";
import { DAY_LABEL, getDayMatrix, summarize, type DayCode } from "@/lib/calendar";
import { availableOf, leaveYearOf } from "@/lib/leave-balances";
import { Badge, Button, DL, EmptyState, Field, FormGrid, Input, LinkButton, Progress, Section, Select, StatCard, StatusBadge, Table, TBody, TD, TH, THead, TR, Textarea, buttonClass } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { DOC_CATEGORIES } from "@/lib/people/constants";
import {
  deleteDocument, deleteEducation, deleteEmergencyContact, deleteExperience, saveEducation, saveEmergencyContact, saveExperience, updateBank, uploadDocument,
} from "@/app/(app)/people/actions";
import { BankFields, PlainOptions } from "./fields";
import type { ProfileEmployee } from "./Profile";

// ───────────────────────────── Compensation ─────────────────────────────

export async function CompensationTab({ emp, admin, currency }: { emp: ProfileEmployee; admin: boolean; currency: string }) {
  const structures = await db.salaryStructure.findMany({
    where: { employeeId: emp.id }, orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
    include: { lines: { include: { component: { select: { name: true, type: true, sortOrder: true } } } } },
  });
  const current = structures.find((x) => x.isCurrent) ?? null;
  const lines = [...(current?.lines ?? [])].sort((a, b) => a.component.sortOrder - b.component.sortOrder);
  const earnings = lines.filter((l) => l.component.type === "EARNING");
  const deductions = lines.filter((l) => l.component.type === "DEDUCTION");

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Current salary" description={current ? `Effective from ${fmtDate(current.effectiveFrom)}` : undefined}
          actions={admin && <LinkButton href="/payroll?tab=salaries" variant="outline" size="sm">Manage in Payroll</LinkButton>}>
          {!current ? <EmptyState title="No salary structure yet" description={admin ? "Set the salary from Payroll - Salaries." : "HR has not set up your salary structure yet."} /> : (
            <div className="text-sm">
              <div className="flex items-center justify-between py-1.5"><span className="text-muted">Basic salary</span><span className="font-medium tabular-nums text-ink">{money(current.basic, currency)}</span></div>
              {earnings.map((l) => (
                <div key={l.id} className="flex items-center justify-between py-1.5"><span className="text-muted">{l.component.name}</span><span className="tabular-nums text-ink">{money(l.amount, currency)}</span></div>
              ))}
              <div className="mt-1 flex items-center justify-between border-t border-line py-2.5"><span className="font-semibold text-ink">Monthly gross</span><span className="text-base font-semibold tabular-nums text-ink">{money(current.gross, currency)}</span></div>
              {deductions.length > 0 && (
                <div className="mt-1 border-t border-line pt-2">
                  <div className="pb-1 text-xs font-medium uppercase tracking-wide text-muted">Recurring deductions</div>
                  {deductions.map((l) => (
                    <div key={l.id} className="flex items-center justify-between py-1.5"><span className="text-muted">{l.component.name}</span><span className="tabular-nums text-ink">- {money(l.amount, currency)}</span></div>
                  ))}
                </div>
              )}
              <p className="mt-3 text-xs text-muted">Tax, EOBI and attendance-based deductions are calculated in each payroll run.</p>
            </div>
          )}
        </Section>

        <Section title="Bank & payment details"
          actions={admin && (
            <Modal size="lg" title="Edit bank & payment details" trigger={<Button variant="outline" size="sm"><Pencil className="h-3.5 w-3.5" />Edit</Button>}>
              <ActionForm action={updateBank.bind(null, emp.id)} submitLabel="Save changes" resetOnSuccess={false}>
                <BankFields d={emp} cols={2} />
                <FormGrid>
                  <Field label="NTN"><Input name="ntn" maxLength={30} defaultValue={emp.ntn ?? ""} /></Field>
                  <Field label="EOBI number"><Input name="eobiNumber" maxLength={30} defaultValue={emp.eobiNumber ?? ""} /></Field>
                </FormGrid>
              </ActionForm>
            </Modal>
          )}>
          <DL items={[
            { label: "Payment mode", value: humanize(emp.paymentMode) },
            { label: "Bank name", value: emp.bankName },
            { label: "Account title", value: emp.accountTitle },
            { label: "Account number", value: emp.accountNumber },
            { label: "IBAN", value: emp.iban },
            { label: "NTN", value: emp.ntn },
            { label: "EOBI number", value: emp.eobiNumber },
          ]} />
          {!admin && <p className="mt-4 text-xs text-muted">To change your bank details, please contact HR.</p>}
        </Section>
      </div>

      <Section title="Salary revision history" padded={false}>
        {structures.length === 0 ? <EmptyState title="No revisions yet" /> : (
          <Table>
            <THead><TR><TH>Effective from</TH><TH className="text-right">Basic</TH><TH className="text-right">Gross</TH><TH className="text-right">Change</TH><TH>Note</TH><TH /></TR></THead>
            <TBody>
              {structures.map((x, i) => {
                const prev = structures[i + 1];
                const diff = prev && prev.gross > 0 ? ((x.gross - prev.gross) / prev.gross) * 100 : null;
                return (
                  <TR key={x.id}>
                    <TD className="whitespace-nowrap">{fmtDate(x.effectiveFrom)}</TD>
                    <TD className="text-right tabular-nums">{money(x.basic, currency)}</TD>
                    <TD className="text-right font-medium tabular-nums">{money(x.gross, currency)}</TD>
                    <TD className={cn("text-right tabular-nums", diff == null ? "text-muted" : diff >= 0 ? "text-emerald-700" : "text-red-700")}>{diff == null ? "-" : `${diff >= 0 ? "+" : ""}${num(diff, 1)}%`}</TD>
                    <TD className="text-muted">{x.note ?? "-"}</TD>
                    <TD>{x.isCurrent && <Badge tone="green">Current</Badge>}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Section>
    </div>
  );
}

// ───────────────────────────── Documents ─────────────────────────────

export async function DocumentsTab({ emp, admin, companyId, viewerName, today }: { emp: ProfileEmployee; admin: boolean; companyId: string; viewerName: string; today: Date }) {
  const docs = await db.employeeDocument.findMany({ where: { employeeId: emp.id }, orderBy: { createdAt: "desc" } });
  const files = await db.storedFile.findMany({ where: { companyId, id: { in: docs.map((d) => d.fileId) } }, select: { id: true, name: true, size: true, uploadedByName: true } });
  const fileOf = new Map(files.map((f) => [f.id, f]));
  const soon = addDays(today, 30);

  const upload = (
    <Modal title="Upload document" description="Any file up to 5 MB." trigger={<Button size="sm"><Plus className="h-3.5 w-3.5" />Upload document</Button>}>
      <ActionForm action={uploadDocument.bind(null, emp.id)} submitLabel="Upload">
        <Field label="Title" required><Input name="title" required maxLength={120} placeholder="e.g. CNIC front & back" /></Field>
        <FormGrid>
          <Field label="Category"><Select name="category" defaultValue="Other"><PlainOptions items={DOC_CATEGORIES} /></Select></Field>
          <Field label="Expiry date" hint="Optional - HR is reminded 30 days before"><Input type="date" name="expiryDate" /></Field>
        </FormGrid>
        <Field label="File" required><Input type="file" name="file" required /></Field>
      </ActionForm>
    </Modal>
  );

  return (
    <Section title="Documents" description="Visible to HR and the employee only." padded={false} actions={upload}>
      {docs.length === 0 ? <EmptyState icon={<FileText />} title="No documents yet" description="Upload CNIC copies, contracts, degrees and experience letters." /> : (
        <Table>
          <THead><TR><TH>Document</TH><TH>Category</TH><TH>Expiry</TH><TH>Uploaded</TH><TH className="text-right">Actions</TH></TR></THead>
          <TBody>
            {docs.map((d) => {
              const f = fileOf.get(d.fileId);
              const canDelete = admin || f?.uploadedByName === viewerName;
              return (
                <TR key={d.id}>
                  <TD>
                    <div className="font-medium text-ink">{d.title}</div>
                    {f && <div className="text-xs text-muted">{f.name} · {f.size >= 1024 * 1024 ? `${num(f.size / 1024 / 1024, 1)} MB` : `${Math.max(1, Math.round(f.size / 1024))} KB`}</div>}
                  </TD>
                  <TD><Badge tone="gray">{d.category}</Badge></TD>
                  <TD className="whitespace-nowrap">
                    {!d.expiryDate ? <span className="text-muted">-</span> : (
                      <span className="inline-flex items-center gap-2">{fmtDate(d.expiryDate)}
                        {d.expiryDate < today ? <Badge tone="red">Expired</Badge> : d.expiryDate <= soon ? <Badge tone="amber">Expiring soon</Badge> : null}
                      </span>
                    )}
                  </TD>
                  <TD className="whitespace-nowrap text-muted">{fmtDate(d.createdAt)}{f?.uploadedByName ? ` by ${f.uploadedByName}` : ""}</TD>
                  <TD>
                    <div className="flex items-center justify-end gap-1">
                      {f ? <a href={`${fileUrl(f.id)}?download`} className={buttonClass("outline", "sm")}><Download className="h-3.5 w-3.5" />Download</a> : <span className="text-xs text-muted">File missing</span>}
                      {canDelete && <ActionButton action={deleteDocument.bind(null, d.id)} confirm={`Delete "${d.title}"? This cannot be undone.`} variant="ghost" size="icon" title="Delete"><Trash2 className="h-4 w-4" /></ActionButton>}
                    </div>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </Section>
  );
}

// ───────────────────────────── Family & background ─────────────────────────────

export async function FamilyTab({ employeeId }: { employeeId: string }) {
  const [contacts, educations, experiences] = await Promise.all([
    db.emergencyContact.findMany({ where: { employeeId }, orderBy: { name: "asc" } }),
    db.education.findMany({ where: { employeeId }, orderBy: [{ year: "desc" }, { degree: "asc" }] }),
    db.workExperience.findMany({ where: { employeeId }, orderBy: [{ fromDate: "desc" }, { company: "asc" }] }),
  ]);
  const addBtn = (label: string) => <Button size="sm" variant="outline"><Plus className="h-3.5 w-3.5" />{label}</Button>;
  const editBtn = <Button size="icon" variant="ghost" title="Edit" aria-label="Edit"><Pencil className="h-4 w-4" /></Button>;
  const actions = (edit: React.ReactNode, del: () => Promise<import("@/lib/action").ActionResult>, what: string) => (
    <div className="flex items-center justify-end gap-1">
      {edit}
      <ActionButton action={del} confirm={`Remove this ${what}?`} variant="ghost" size="icon" title="Remove"><Trash2 className="h-4 w-4" /></ActionButton>
    </div>
  );

  const contactForm = (c?: (typeof contacts)[number]) => (
    <ActionForm action={saveEmergencyContact.bind(null, employeeId)} resetOnSuccess={!c}>
      {c && <input type="hidden" name="id" value={c.id} />}
      <FormGrid>
        <Field label="Name" required><Input name="name" required maxLength={100} defaultValue={c?.name ?? ""} /></Field>
        <Field label="Relation" required><Input name="relation" required maxLength={60} placeholder="e.g. Father, Spouse" defaultValue={c?.relation ?? ""} /></Field>
      </FormGrid>
      <Field label="Phone" required><Input name="phone" type="tel" required defaultValue={c?.phone ?? ""} /></Field>
      <Field label="Address"><Textarea name="address" rows={2} maxLength={300} defaultValue={c?.address ?? ""} /></Field>
    </ActionForm>
  );
  const educationForm = (e?: (typeof educations)[number]) => (
    <ActionForm action={saveEducation.bind(null, employeeId)} resetOnSuccess={!e}>
      {e && <input type="hidden" name="id" value={e.id} />}
      <Field label="Degree / certificate" required><Input name="degree" required maxLength={120} placeholder="e.g. BS Computer Science" defaultValue={e?.degree ?? ""} /></Field>
      <Field label="Institute" required><Input name="institute" required maxLength={150} defaultValue={e?.institute ?? ""} /></Field>
      <FormGrid>
        <Field label="Passing year"><Input name="year" type="number" min={1950} max={2100} defaultValue={e?.year ?? ""} /></Field>
        <Field label="Grade / CGPA"><Input name="grade" maxLength={30} defaultValue={e?.grade ?? ""} /></Field>
      </FormGrid>
    </ActionForm>
  );
  const experienceForm = (x?: (typeof experiences)[number]) => (
    <ActionForm action={saveExperience.bind(null, employeeId)} resetOnSuccess={!x}>
      {x && <input type="hidden" name="id" value={x.id} />}
      <FormGrid>
        <Field label="Company" required><Input name="company" required maxLength={120} defaultValue={x?.company ?? ""} /></Field>
        <Field label="Job title" required><Input name="title" required maxLength={120} defaultValue={x?.title ?? ""} /></Field>
        <Field label="From"><Input name="fromDate" type="date" defaultValue={ymd(x?.fromDate)} /></Field>
        <Field label="To"><Input name="toDate" type="date" defaultValue={ymd(x?.toDate)} /></Field>
      </FormGrid>
      <Field label="Notes"><Textarea name="notes" rows={2} maxLength={500} defaultValue={x?.notes ?? ""} /></Field>
    </ActionForm>
  );

  return (
    <div className="space-y-5">
      <Section title="Emergency contacts" padded={false} actions={<Modal title="Add emergency contact" trigger={addBtn("Add contact")}>{contactForm()}</Modal>}>
        {contacts.length === 0 ? <EmptyState title="No emergency contacts" description="Add at least one person we can reach in an emergency." /> : (
          <Table>
            <THead><TR><TH>Name</TH><TH>Relation</TH><TH>Phone</TH><TH>Address</TH><TH /></TR></THead>
            <TBody>
              {contacts.map((c) => (
                <TR key={c.id}>
                  <TD className="font-medium text-ink">{c.name}</TD><TD>{c.relation}</TD><TD className="whitespace-nowrap">{c.phone}</TD><TD className="text-muted">{c.address ?? "-"}</TD>
                  <TD>{actions(<Modal title="Edit emergency contact" trigger={editBtn}>{contactForm(c)}</Modal>, deleteEmergencyContact.bind(null, employeeId, c.id), "contact")}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      <Section title="Education" padded={false} actions={<Modal title="Add education" trigger={addBtn("Add education")}>{educationForm()}</Modal>}>
        {educations.length === 0 ? <EmptyState title="No education records" description="Add degrees and certifications." /> : (
          <Table>
            <THead><TR><TH>Degree</TH><TH>Institute</TH><TH>Year</TH><TH>Grade</TH><TH /></TR></THead>
            <TBody>
              {educations.map((e) => (
                <TR key={e.id}>
                  <TD className="font-medium text-ink">{e.degree}</TD><TD>{e.institute}</TD><TD>{e.year ?? "-"}</TD><TD>{e.grade ?? "-"}</TD>
                  <TD>{actions(<Modal title="Edit education" trigger={editBtn}>{educationForm(e)}</Modal>, deleteEducation.bind(null, employeeId, e.id), "education record")}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      <Section title="Work experience" padded={false} actions={<Modal title="Add work experience" trigger={addBtn("Add experience")}>{experienceForm()}</Modal>}>
        {experiences.length === 0 ? <EmptyState title="No previous experience recorded" description="Add previous employers and roles." /> : (
          <Table>
            <THead><TR><TH>Company</TH><TH>Job title</TH><TH>Period</TH><TH>Notes</TH><TH /></TR></THead>
            <TBody>
              {experiences.map((x) => (
                <TR key={x.id}>
                  <TD className="font-medium text-ink">{x.company}</TD><TD>{x.title}</TD>
                  <TD className="whitespace-nowrap">{x.fromDate || x.toDate ? `${x.fromDate ? fmtDate(x.fromDate, { month: "short", year: "numeric" }) : "?"} - ${x.toDate ? fmtDate(x.toDate, { month: "short", year: "numeric" }) : "?"}` : "-"}</TD>
                  <TD className="text-muted">{x.notes ?? "-"}</TD>
                  <TD>{actions(<Modal title="Edit work experience" trigger={editBtn}>{experienceForm(x)}</Modal>, deleteExperience.bind(null, employeeId, x.id), "experience record")}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>
    </div>
  );
}

// ───────────────────────────── Time off & attendance ─────────────────────────────

const DAY_STYLE: Record<DayCode, string> = {
  P: "bg-emerald-50 text-emerald-700", L: "bg-amber-50 text-amber-700", HD: "bg-amber-50 text-amber-700", A: "bg-red-50 text-red-700",
  LV: "bg-sky-50 text-sky-700", UL: "bg-violet-50 text-violet-700", H: "bg-violet-50 text-violet-700", W: "bg-slate-100 text-slate-500", "-": "bg-white text-slate-300",
};

export async function TimeTab({ emp, companyId, today, self }: { emp: ProfileEmployee; companyId: string; today: Date; self: boolean }) {
  const settings = await db.companySettings.findUnique({ where: { companyId }, select: { leaveYearStartMonth: true } });
  const year = leaveYearOf(today, settings?.leaveYearStartMonth ?? 1);
  const y = today.getUTCFullYear(), m = today.getUTCMonth() + 1;
  const { start, end } = monthRange(y, m);
  const [balances, matrix] = await Promise.all([
    db.leaveBalance.findMany({ where: { employeeId: emp.id, year, leaveType: { companyId } }, include: { leaveType: { select: { name: true, color: true, isPaid: true } } }, orderBy: { leaveType: { name: "asc" } } }),
    getDayMatrix(companyId, { from: start, to: end, employeeIds: [emp.id] }),
  ]);
  const days = matrix.get(emp.id) ?? [];
  const sum = summarize(days);

  return (
    <div className="space-y-5">
      <Section title={`Leave balances - ${year}`} padded={false} actions={<LinkButton href="/leave" variant="outline" size="sm">{self ? "Apply / view leave" : "Open Leave"}</LinkButton>}>
        {balances.length === 0 ? <EmptyState title="No leave balances for this year" description="Balances are created when leave types are set up." /> : (
          <Table>
            <THead><TR><TH>Leave type</TH><TH className="text-right">Entitled</TH><TH className="text-right">Used</TH><TH className="text-right">Available</TH><TH className="w-40">Usage</TH></TR></THead>
            <TBody>
              {balances.map((b) => {
                const entitled = b.allocated + b.carried + b.adjusted;
                const available = availableOf(b);
                return (
                  <TR key={b.id}>
                    <TD><span className="inline-flex items-center gap-2 font-medium text-ink"><span className="h-2.5 w-2.5 rounded-full" style={{ background: b.leaveType.color }} />{b.leaveType.name}{!b.leaveType.isPaid && <Badge tone="gray">Unpaid</Badge>}</span></TD>
                    <TD className="text-right tabular-nums">{num(entitled, 1)}{b.carried > 0 && <span className="text-xs text-muted"> (incl. {num(b.carried, 1)} carried)</span>}</TD>
                    <TD className="text-right tabular-nums">{num(b.used, 1)}</TD>
                    <TD className={cn("text-right font-semibold tabular-nums", available < 0 ? "text-red-700" : "text-ink")}>{num(available, 1)}</TD>
                    <TD><Progress value={entitled > 0 ? (b.used / entitled) * 100 : 0} tone={entitled > 0 && b.used / entitled > 0.85 ? "amber" : "brand"} /></TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Section>

      <Section title={`Attendance - ${monthName(m)} ${y}`} actions={<LinkButton href="/attendance" variant="outline" size="sm">Open Attendance</LinkButton>}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <StatCard label="Working days" value={sum.workingDays} />
          <StatCard label="Present" value={num(sum.present, 1)} tone="green" />
          <StatCard label="Late" value={sum.lateCount} tone="amber" />
          <StatCard label="Absent" value={num(sum.absent, 1)} tone="red" />
          <StatCard label="On leave" value={num(sum.paidLeave + sum.unpaidLeave, 1)} tone="blue" />
          <StatCard label="Hours worked" value={fmtMinutes(sum.workedMinutes)} />
        </div>
        {days.length > 0 && (
          <>
            <div className="mt-5 flex flex-wrap gap-1.5">
              {days.map((d) => (
                <div key={d.ymd} title={`${fmtDate(d.date)} - ${d.holiday ?? d.leave?.typeName ?? DAY_LABEL[d.code]}`}
                  className={cn("grid h-11 w-9 place-items-center rounded-md border border-line text-center leading-none", DAY_STYLE[d.code], d.ymd === ymd(today) && "ring-2 ring-brand-500/40")}>
                  <span className="text-[10px] opacity-70">{d.date.getUTCDate()}</span>
                  <span className="text-[11px] font-semibold">{d.code}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              {(["P", "L", "HD", "A", "LV", "UL", "H", "W"] as DayCode[]).map((c) => <span key={c}><span className="font-semibold text-ink">{c}</span> {DAY_LABEL[c]}</span>)}
            </div>
          </>
        )}
      </Section>
    </div>
  );
}

// ───────────────────────────── Assets ─────────────────────────────

export async function AssetsTab({ employeeId, companyId }: { employeeId: string; companyId: string }) {
  const assets = await db.asset.findMany({
    where: { companyId, assignedToId: employeeId }, orderBy: { name: "asc" },
    include: { assignments: { where: { employeeId, returnedAt: null }, orderBy: { assignedAt: "desc" }, take: 1, select: { assignedAt: true } } },
  });
  return (
    <Section title="Assigned assets" description="Company property currently issued to this employee." padded={false} actions={<LinkButton href="/assets" variant="outline" size="sm">Open Assets</LinkButton>}>
      {assets.length === 0 ? <EmptyState icon={<Laptop />} title="No assets assigned" description="Laptops, phones and other equipment issued to this employee appear here." /> : (
        <Table>
          <THead><TR><TH>Asset</TH><TH>Tag</TH><TH>Category</TH><TH>Serial no.</TH><TH>Condition</TH><TH>Assigned on</TH><TH>Status</TH></TR></THead>
          <TBody>
            {assets.map((a) => (
              <TR key={a.id}>
                <TD className="font-medium text-ink">{a.name}</TD>
                <TD className="whitespace-nowrap tabular-nums">{a.tag}</TD>
                <TD>{a.category}</TD>
                <TD className="text-muted">{a.serialNumber ?? "-"}</TD>
                <TD>{a.condition ?? "-"}</TD>
                <TD className="whitespace-nowrap">{a.assignments[0] ? fmtDate(a.assignments[0].assignedAt) : "-"}</TD>
                <TD><StatusBadge status={a.status} /></TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Section>
  );
}
