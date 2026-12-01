/** The employee profile (header + URL tabs). Rendered by /people/[id] and /me. Server component. */
import Link from "next/link";
import { notFound } from "next/navigation";
import type { JobEventType, Prisma } from "@prisma/client";
import { Building2, Camera, Clock3, Hash, Mail, MapPin, Pencil, Phone, UserRound } from "lucide-react";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { fmtDate, fmtDateTime, today, ymd } from "@/lib/dates";
import { fullName, humanize } from "@/lib/format";
import { fileUrl } from "@/lib/files";
import { Avatar, Badge, Button, Card, DL, EmptyState, Field, FormGrid, Input, LinkButton, Section, Select, StatusBadge, Tabs, Textarea, type Tone } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { EMPLOYMENT_TYPES, ROLE_LABEL, WORKING_STATUSES, WORK_MODES, type OrgOptions } from "@/lib/people/constants";
import { loadOrgOptions, profileAccess, tenure, type ProfileAccess } from "@/lib/people/queries";
import { changeManager, changeStatus, changeTerms, confirmProbation, promoteEmployee, removeAvatar, transferEmployee, updateContact, updateEmployee, uploadAvatar } from "@/app/(app)/people/actions";
import { ContactFields, FormSection, IdentityFields, Options, PlainOptions } from "./fields";
import { AssetsTab, CompensationTab, DocumentsTab, FamilyTab, TimeTab } from "./ProfileSections";

const profileInclude = {
  department: { select: { id: true, name: true } },
  designation: { select: { id: true, title: true, grade: true } },
  branch: { select: { id: true, name: true, city: true } },
  shift: { select: { id: true, name: true, startTime: true, endTime: true } },
  manager: { select: { id: true, firstName: true, lastName: true, avatarFileId: true } },
  user: { select: { role: true, isActive: true, lastLoginAt: true } },
} satisfies Prisma.EmployeeInclude;
export type ProfileEmployee = Prisma.EmployeeGetPayload<{ include: typeof profileInclude }>;

const TABS: { key: string; label: string; for: ProfileAccess[] }[] = [
  { key: "overview", label: "Overview", for: ["admin", "self", "manager"] },
  { key: "job", label: "Job & history", for: ["admin", "self", "manager"] },
  { key: "compensation", label: "Compensation", for: ["admin", "self"] },
  { key: "documents", label: "Documents", for: ["admin", "self"] },
  { key: "family", label: "Family & background", for: ["admin", "self"] },
  { key: "time", label: "Time off & attendance", for: ["admin", "self", "manager"] },
  { key: "assets", label: "Assets", for: ["admin", "self", "manager"] },
];

export async function Profile({ s, employeeId, base, tab, back }: { s: Session; employeeId: string; base: string; tab?: string; back?: { href: string; label: string } }) {
  const emp = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId }, include: profileInclude });
  if (!emp) notFound();
  const access = await profileAccess(s, emp.id);
  const name = fullName(emp);
  const backLink = back && <Link href={back.href} className="mb-2 inline-block text-[13px] text-muted hover:text-brand-700">← {back.label}</Link>;

  if (access === "public") {
    // Colleagues see a public card only; people who have left are not listed at all.
    if (!(WORKING_STATUSES as readonly string[]).includes(emp.status)) notFound();
    return (
      <div className="mx-auto max-w-xl">
        {backLink}
        <Card className="p-6">
          <div className="flex items-center gap-4">
            <Avatar name={name} size={64} />
            <div className="min-w-0">
              <h1 className="truncate text-xl font-semibold tracking-tight text-ink">{name}</h1>
              <p className="text-sm text-muted">{[emp.designation?.title, emp.department?.name].filter(Boolean).join(" · ") || "No designation"}</p>
            </div>
          </div>
          <div className="mt-5 border-t border-line pt-5">
            <DL items={[
              { label: "Designation", value: emp.designation?.title },
              { label: "Department", value: emp.department?.name },
              { label: "Branch", value: emp.branch?.name },
              { label: "Reports to", value: emp.manager && <Link href={`/people/${emp.manager.id}`} className="text-brand-700 hover:underline">{fullName(emp.manager)}</Link> },
              { label: "Work e-mail", value: <a href={`mailto:${emp.email}`} className="text-brand-700 hover:underline">{emp.email}</a> },
              { label: "Phone", value: emp.phone && <a href={`tel:${emp.phone}`} className="text-brand-700 hover:underline">{emp.phone}</a> },
            ]} />
          </div>
        </Card>
      </div>
    );
  }

  const tabs = TABS.filter((t) => t.for.includes(access));
  const active = tabs.some((t) => t.key === tab) ? tab! : "overview";
  const now = today(s.company.timezone);
  const admin = access === "admin";
  const canEditPhoto = admin || access === "self";

  return (
    <>
      {backLink}
      <Card className="mb-5 p-5">
        <div className="flex flex-wrap items-start gap-4">
          <div className="relative shrink-0">
            <Avatar name={name} src={fileUrl(emp.avatarFileId)} size={72} />
            {canEditPhoto && (
              <Modal size="sm" title="Profile photo" description="PNG, JPG or WebP, up to 5 MB."
                trigger={<button type="button" aria-label="Change photo" title="Change photo" className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border border-line bg-white text-muted shadow-sm hover:text-brand-700"><Camera className="h-3.5 w-3.5" /></button>}>
                <ActionForm action={uploadAvatar.bind(null, emp.id)} submitLabel="Upload photo"
                  footer={emp.avatarFileId ? <ActionButton action={removeAvatar.bind(null, emp.id)} variant="ghost" size="md" confirm="Remove the current photo?">Remove photo</ActionButton> : undefined}>
                  <Field label="Image" required><Input type="file" name="file" accept="image/png,image/jpeg,image/webp,image/gif" required /></Field>
                </ActionForm>
              </Modal>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[22px] font-semibold tracking-tight text-ink">{name}</h1>
              <StatusBadge status={emp.status} />
              {admin && emp.user && !emp.user.isActive && <Badge tone="gray">Login disabled</Badge>}
            </div>
            <p className="mt-0.5 text-sm text-muted">{[emp.designation?.title, emp.department?.name].filter(Boolean).join(" · ") || "No designation assigned"}</p>
            <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-muted">
              <span className="inline-flex items-center gap-1.5"><Hash className="h-3.5 w-3.5" />{emp.code}</span>
              <span className="inline-flex items-center gap-1.5"><UserRound className="h-3.5 w-3.5" />{emp.manager ? <>Reports to <Link href={`/people/${emp.manager.id}`} className="font-medium text-brand-700 hover:underline">{fullName(emp.manager)}</Link></> : "No reporting manager"}</span>
              <span className="inline-flex items-center gap-1.5"><Clock3 className="h-3.5 w-3.5" />{tenure(emp.joinDate, emp.exitDate ?? now)}{emp.exitDate ? " of service" : ` · joined ${fmtDate(emp.joinDate)}`}</span>
              {emp.branch && <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{emp.branch.name}</span>}
              <span className="inline-flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" /><a href={`mailto:${emp.email}`} className="hover:text-brand-700">{emp.email}</a></span>
              {emp.phone && <span className="inline-flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" />{emp.phone}</span>}
            </div>
          </div>
        </div>
      </Card>

      <Tabs base={base} active={active} tabs={tabs.map(({ key, label }) => ({ key, label }))} />

      {active === "overview" && <OverviewTab emp={emp} access={access} tz={s.company.timezone} />}
      {active === "job" && <JobTab emp={emp} access={access} companyId={s.companyId} todayYmd={ymd(now)} />}
      {active === "compensation" && <CompensationTab emp={emp} admin={admin} currency={s.company.currency} />}
      {active === "documents" && <DocumentsTab emp={emp} admin={admin} companyId={s.companyId} viewerName={s.name} today={now} />}
      {active === "family" && <FamilyTab employeeId={emp.id} />}
      {active === "time" && <TimeTab emp={emp} companyId={s.companyId} today={now} self={s.employeeId === emp.id} />}
      {active === "assets" && <AssetsTab employeeId={emp.id} companyId={s.companyId} />}
    </>
  );
}

// ───────────────────────────── Overview ─────────────────────────────

function OverviewTab({ emp, access, tz }: { emp: ProfileEmployee; access: ProfileAccess; tz: string }) {
  const admin = access === "admin";
  const full = admin || access === "self";
  const d = { ...emp, dateOfBirth: ymd(emp.dateOfBirth) };
  const job = [
    { label: "Employee code", value: emp.code },
    { label: "Department", value: emp.department?.name },
    { label: "Designation", value: emp.designation ? `${emp.designation.title}${emp.designation.grade ? ` (${emp.designation.grade})` : ""}` : null },
    { label: "Branch", value: emp.branch ? [emp.branch.name, emp.branch.city].filter(Boolean).join(", ") : null },
    { label: "Reporting manager", value: emp.manager && <Link href={`/people/${emp.manager.id}`} className="text-brand-700 hover:underline">{fullName(emp.manager)}</Link> },
    { label: "Shift", value: emp.shift ? `${emp.shift.name} (${emp.shift.startTime} - ${emp.shift.endTime})` : null },
    { label: "Employment type", value: humanize(emp.employmentType) },
    { label: "Work mode", value: humanize(emp.workMode) },
    { label: "Join date", value: fmtDate(emp.joinDate) },
    ...(emp.status === "PROBATION" || emp.probationEndDate ? [{ label: "Probation ends", value: emp.probationEndDate ? fmtDate(emp.probationEndDate) : null }] : []),
    { label: "Confirmation date", value: emp.confirmationDate ? fmtDate(emp.confirmationDate) : null },
    ...(emp.contractEndDate ? [{ label: "Contract ends", value: fmtDate(emp.contractEndDate) }] : []),
    ...(emp.exitDate ? [{ label: "Exit date", value: fmtDate(emp.exitDate) }] : []),
    ...(admin && emp.user ? [
      { label: "System role", value: ROLE_LABEL[emp.user.role] ?? humanize(emp.user.role) },
      { label: "Last sign-in", value: emp.user.lastLoginAt ? fmtDateTime(emp.user.lastLoginAt, tz) : "Never" },
    ] : []),
  ];

  return (
    <div className="space-y-5">
      {full && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="Personal"
            actions={admin && (
              <Modal size="xl" title={`Edit ${fullName(emp)}`} description="Department, designation, manager and status are changed from the Job & history tab so the change is recorded."
                trigger={<Button variant="outline" size="sm"><Pencil className="h-3.5 w-3.5" />Edit profile</Button>}>
                <ActionForm action={updateEmployee.bind(null, emp.id)} submitLabel="Save changes" resetOnSuccess={false} className="space-y-6">
                  <FormSection title="Personal"><IdentityFields d={d} /><ContactFields d={d} /></FormSection>
                  <FormSection title="Employment record">
                    <FormGrid cols={3}>
                      <Field label="Work e-mail" required hint="Changing it changes the sign-in e-mail"><Input name="email" type="email" required defaultValue={emp.email} /></Field>
                      <Field label="Join date" required><Input name="joinDate" type="date" required defaultValue={ymd(emp.joinDate)} /></Field>
                      <Field label="Probation end date"><Input name="probationEndDate" type="date" defaultValue={ymd(emp.probationEndDate)} /></Field>
                      <Field label="Contract end date"><Input name="contractEndDate" type="date" defaultValue={ymd(emp.contractEndDate)} /></Field>
                      <Field label="Nationality"><Input name="nationality" maxLength={60} defaultValue={emp.nationality ?? ""} /></Field>
                      <Field label="NTN"><Input name="ntn" maxLength={30} defaultValue={emp.ntn ?? ""} /></Field>
                      <Field label="EOBI number"><Input name="eobiNumber" maxLength={30} defaultValue={emp.eobiNumber ?? ""} /></Field>
                    </FormGrid>
                  </FormSection>
                </ActionForm>
              </Modal>
            )}>
            <DL items={[
              { label: "Full name", value: fullName(emp) },
              { label: "Father's name", value: emp.fatherName },
              { label: "Gender", value: emp.gender },
              { label: "Date of birth", value: emp.dateOfBirth ? fmtDate(emp.dateOfBirth) : null },
              { label: "CNIC", value: emp.cnic },
              { label: "Nationality", value: emp.nationality },
              { label: "Marital status", value: emp.maritalStatus },
              { label: "Blood group", value: emp.bloodGroup },
            ]} />
          </Section>
          <Section title="Contact"
            actions={(
              <Modal size="lg" title="Edit contact details" trigger={<Button variant="outline" size="sm"><Pencil className="h-3.5 w-3.5" />Edit contact</Button>}>
                <ActionForm action={updateContact.bind(null, emp.id)} submitLabel="Save changes" resetOnSuccess={false}>
                  <ContactFields d={d} cols={2} />
                </ActionForm>
              </Modal>
            )}>
            <DL items={[
              { label: "Work e-mail", value: <a href={`mailto:${emp.email}`} className="text-brand-700 hover:underline">{emp.email}</a> },
              { label: "Personal e-mail", value: emp.personalEmail },
              { label: "Mobile phone", value: emp.phone },
              { label: "City", value: emp.city },
              { label: "Address", value: emp.address },
            ]} />
            {access === "self" && <p className="mt-4 text-xs text-muted">You can update your contact details yourself. For any other correction, please contact HR.</p>}
          </Section>
        </div>
      )}
      {!full && (
        <Section title="Contact">
          <DL cols={3} items={[
            { label: "Work e-mail", value: <a href={`mailto:${emp.email}`} className="text-brand-700 hover:underline">{emp.email}</a> },
            { label: "Mobile phone", value: emp.phone },
            { label: "Branch", value: emp.branch?.name },
          ]} />
        </Section>
      )}
      <Section title="Job details" actions={admin && <LinkButton href={`/people/${emp.id}?tab=job`} variant="outline" size="sm"><Building2 className="h-3.5 w-3.5" />Change job details</LinkButton>}>
        <DL cols={3} items={job} />
      </Section>
    </div>
  );
}

// ───────────────────────────── Job & history ─────────────────────────────

const EVENT: Record<JobEventType, { label: string; tone: Tone }> = {
  JOINED: { label: "Joined", tone: "green" }, CONFIRMATION: { label: "Confirmation", tone: "green" }, PROMOTION: { label: "Designation change", tone: "purple" },
  TRANSFER: { label: "Transfer", tone: "blue" }, SALARY_REVISION: { label: "Salary revision", tone: "brand" }, MANAGER_CHANGE: { label: "Manager change", tone: "blue" },
  STATUS_CHANGE: { label: "Status / terms change", tone: "amber" }, EXIT: { label: "Exit", tone: "red" },
};

function EffectiveFields({ todayYmd, dateLabel = "Effective date" }: { todayYmd: string; dateLabel?: string }) {
  return (
    <>
      <Field label={dateLabel} required><Input type="date" name="effectiveDate" required defaultValue={todayYmd} /></Field>
      <Field label="Note" hint="Shown in the employee's job history"><Textarea name="note" rows={2} maxLength={300} /></Field>
    </>
  );
}

async function JobTab({ emp, access, companyId, todayYmd }: { emp: ProfileEmployee; access: ProfileAccess; companyId: string; todayYmd: string }) {
  const admin = access === "admin";
  const [history, options] = await Promise.all([
    db.jobHistory.findMany({
      // Salary revisions carry amounts: never shown to the manager view.
      where: { employeeId: emp.id, ...(access === "manager" ? { type: { not: "SALARY_REVISION" } } : {}) },
      orderBy: [{ effectiveDate: "desc" }, { createdAt: "desc" }],
    }),
    admin ? loadOrgOptions(companyId) : Promise.resolve<OrgOptions | null>(null),
  ]);
  const exited = emp.status === "RESIGNED" || emp.status === "TERMINATED";

  return (
    <div className="space-y-5">
      {admin && options && (
        <Section title="Job actions" description="Every change is recorded in the history below and the employee is notified.">
          <div className="flex flex-wrap gap-2">
            {emp.status === "PROBATION" && (
              <Modal title="Confirm probation" description={`${fullName(emp)} becomes a confirmed (active) employee.`} trigger={<Button size="sm">Confirm probation</Button>}>
                <ActionForm action={confirmProbation.bind(null, emp.id)} submitLabel="Confirm employee">
                  <EffectiveFields todayYmd={todayYmd} dateLabel="Confirmation date" />
                </ActionForm>
              </Modal>
            )}
            <Modal title="Promote / change designation" trigger={<Button variant="outline" size="sm">Promote / change designation</Button>}>
              {options.designations.length === 0 ? <NoOptions what="designations" /> : (
                <ActionForm action={promoteEmployee.bind(null, emp.id)} submitLabel="Save designation">
                  <Field label="Current designation"><Input disabled defaultValue={emp.designation?.title ?? "Not assigned"} /></Field>
                  <Field label="New designation" required><Select name="designationId" required defaultValue=""><Options items={options.designations.filter((o) => o.id !== emp.designationId)} empty="Select designation" /></Select></Field>
                  <EffectiveFields todayYmd={todayYmd} />
                </ActionForm>
              )}
            </Modal>
            <Modal title="Transfer" description="Move the employee to another department and / or branch." trigger={<Button variant="outline" size="sm">Transfer</Button>}>
              <ActionForm action={transferEmployee.bind(null, emp.id)} submitLabel="Save transfer">
                <FormGrid>
                  <Field label="Department"><Select name="departmentId" defaultValue={emp.departmentId ?? ""}><Options items={options.departments} empty="Not assigned" /></Select></Field>
                  <Field label="Branch"><Select name="branchId" defaultValue={emp.branchId ?? ""}><Options items={withCurrent(options.branches, emp.branch && { id: emp.branch.id, label: emp.branch.name })} empty="Not assigned" /></Select></Field>
                </FormGrid>
                <EffectiveFields todayYmd={todayYmd} />
              </ActionForm>
            </Modal>
            <Modal title="Change reporting manager" trigger={<Button variant="outline" size="sm">Change manager</Button>}>
              <ActionForm action={changeManager.bind(null, emp.id)} submitLabel="Save manager">
                <Field label="Reporting manager"><Select name="managerId" defaultValue={emp.managerId ?? ""}><Options items={options.managers.filter((o) => o.id !== emp.id)} empty="No manager" /></Select></Field>
                <EffectiveFields todayYmd={todayYmd} />
              </ActionForm>
            </Modal>
            <Modal title="Change shift / employment type" trigger={<Button variant="outline" size="sm">Change shift / employment type</Button>}>
              <ActionForm action={changeTerms.bind(null, emp.id)} submitLabel="Save changes">
                <Field label="Shift"><Select name="shiftId" defaultValue={emp.shiftId ?? ""}><Options items={withCurrent(options.shifts, emp.shift && { id: emp.shift.id, label: emp.shift.name })} empty="No shift" /></Select></Field>
                <FormGrid>
                  <Field label="Employment type"><Select name="employmentType" defaultValue={emp.employmentType}><PlainOptions items={EMPLOYMENT_TYPES} human /></Select></Field>
                  <Field label="Work mode"><Select name="workMode" defaultValue={emp.workMode}><PlainOptions items={WORK_MODES} human /></Select></Field>
                </FormGrid>
                <EffectiveFields todayYmd={todayYmd} />
              </ActionForm>
            </Modal>
            <Modal title={exited ? "Reinstate employee" : "Change status"} description={exited ? "Brings the employee back as a current employee and re-enables their login." : "Resignations and terminations are handled in Offboarding."}
              trigger={<Button variant="outline" size="sm">{exited ? "Reinstate" : "Change status"}</Button>}>
              <ActionForm action={changeStatus.bind(null, emp.id)} submitLabel={exited ? "Reinstate" : "Save status"}>
                <Field label="Current status"><Input disabled defaultValue={humanize(emp.status)} /></Field>
                <Field label="New status" required>
                  <Select name="status" required defaultValue="">
                    <option value="">Select status</option>
                    {WORKING_STATUSES.filter((x) => x !== emp.status).map((x) => <option key={x} value={x}>{humanize(x)}</option>)}
                  </Select>
                </Field>
                <EffectiveFields todayYmd={todayYmd} />
              </ActionForm>
            </Modal>
            {!exited && <LinkButton href="/offboarding" variant="ghost" size="sm">Resignation / termination (Offboarding)</LinkButton>}
          </div>
        </Section>
      )}

      <Section title="Job history">
        {history.length === 0 ? <EmptyState title="No history yet" description="Promotions, transfers and other changes will appear here." /> : (
          <ol className="relative ml-2 space-y-5 border-l border-line pl-6">
            {history.map((h) => (
              <li key={h.id} className="relative">
                <span className="absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand-500 ring-1 ring-brand-200" />
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={EVENT[h.type].tone}>{EVENT[h.type].label}</Badge>
                  <span className="text-[13px] font-medium text-ink">{fmtDate(h.effectiveDate)}</span>
                </div>
                <div className="mt-1 text-sm text-ink">
                  {h.fromValue ? <><span className="text-muted">{h.fromValue}</span> <span className="text-muted">→</span> </> : null}
                  <span className="font-medium">{h.toValue ?? "-"}</span>
                </div>
                {h.note && <p className="mt-0.5 text-[13px] text-muted">{h.note}</p>}
                {h.createdByName && <p className="mt-0.5 text-xs text-muted">Recorded by {h.createdByName}</p>}
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}

/** Keeps the employee's current (possibly deactivated) branch / shift selectable. */
function withCurrent(items: OrgOptions["branches"], current: { id: string; label: string } | null | undefined) {
  return current && !items.some((o) => o.id === current.id) ? [...items, current] : items;
}
function NoOptions({ what }: { what: string }) {
  return <p className="text-sm text-muted">There are no {what} yet. Add them in <Link href="/settings/organization" className="font-medium text-brand-700 hover:underline">Settings - Organization</Link> first.</p>;
}
