import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { AlertTriangle, CheckCircle2, FileSignature, FileText, FolderOpen, Mail, Paperclip, Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession, type Session } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { fmtDateTime } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { POLICY_CATEGORIES, WORKING_STATUSES } from "@/lib/documents";
import {
  Badge, Button, Card, EmptyState, FilterBar, Input, LinkButton, PageHeader, Person, Progress, Section,
  Table, TBody, TD, TH, THead, TR, Tabs,
} from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { Pager } from "@/components/helpdesk/Pager";
import { IssueLetterForm } from "@/components/documents/IssueLetterForm";
import { PlaceholderList, PolicyFields, TemplateFields } from "@/components/documents/parts";
import { acknowledgePolicy, deleteLetter, deletePolicy, deleteTemplate, savePolicy, saveTemplate } from "./actions";

export const metadata = { title: "Documents & Letters" };

type SP = Record<string, string | undefined>;
const PAGE_SIZE = 25;
const fileSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const me = s.employeeId;
  const tabs = [
    { key: "company", label: "Company documents" },
    ...(me ? [{ key: "mine", label: "My letters" }] : []),
    ...(admin ? [{ key: "letters", label: "Letters" }, { key: "templates", label: "Templates" }] : []),
  ];
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? "company";
  return (
    <>
      <PageHeader title="Documents & Letters" description="Company policies, handbooks and forms, and official letters." />
      <Tabs base="/documents" active={tab} tabs={tabs} />
      {tab === "company" && <CompanyDocuments s={s} admin={admin} />}
      {tab === "mine" && me && <MyLetters s={s} me={me} />}
      {tab === "letters" && admin && <Letters s={s} sp={sp} />}
      {tab === "templates" && admin && <Templates s={s} />}
    </>
  );
}

// ───────────────────────── Company documents ─────────────────────────

async function CompanyDocuments({ s, admin }: { s: Session; admin: boolean }) {
  const me = s.employeeId;
  const tz = s.company.timezone;
  const working = { in: [...WORKING_STATUSES] };
  const [policies, headcount, ackCounts] = await Promise.all([
    db.policyDocument.findMany({
      where: { companyId: s.companyId },
      orderBy: [{ category: "asc" }, { title: "asc" }],
      include: { acks: { where: { employeeId: me ?? "" }, select: { ackAt: true } } },
    }),
    admin ? db.employee.count({ where: { companyId: s.companyId, status: working } }) : 0,
    admin ? db.policyAck.groupBy({ by: ["policyId"], where: { policy: { companyId: s.companyId }, employee: { status: working } }, _count: { _all: true } }) : [],
  ]);
  const fileIds = policies.map((p) => p.fileId).filter((x): x is string => !!x);
  const files = fileIds.length ? await db.storedFile.findMany({ where: { id: { in: fileIds }, companyId: s.companyId }, select: { id: true, name: true, size: true } }) : [];
  const fileOf = (id: string | null) => files.find((f) => f.id === id);
  const toAck = me ? policies.filter((p) => p.requiresAck && p.acks.length === 0) : [];
  const order = [...POLICY_CATEGORIES] as string[];
  const categories = [...new Set(policies.map((p) => p.category))].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b));

  const add = admin && (
    <Modal trigger={<Button><Plus className="h-4 w-4" />Add document</Button>} title="Add company document" size="lg" description="Published to every employee straight away.">
      <ActionForm action={savePolicy} submitLabel="Publish"><PolicyFields /></ActionForm>
    </Modal>
  );

  return (
    <div className="space-y-5">
      {toAck.length > 0 && (
        <Card className="border-amber-200 bg-amber-50 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-amber-900">{toAck.length === 1 ? "1 document needs" : `${toAck.length} documents need`} your acknowledgement</div>
              <ul className="mt-2 space-y-1.5">
                {toAck.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <Link href={`/documents/policies/${p.id}`} className="font-medium text-amber-900 underline decoration-amber-300 underline-offset-2 hover:decoration-amber-600">{p.title}</Link>
                    <LinkButton href={`/documents/policies/${p.id}`} size="sm" variant="outline">Read and acknowledge</LinkButton>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>
      )}
      {admin && <div className="flex justify-end">{add}</div>}
      {policies.length === 0 ? (
        <Section><EmptyState icon={<FolderOpen />} title="No company documents yet" description={admin ? "Publish policies, the employee handbook and forms so everyone can find them in one place." : "Policies, handbooks and forms shared by your company will appear here."} action={add} /></Section>
      ) : (
        categories.map((cat) => (
          <Section key={cat} title={cat} padded={false}>
            <ul className="divide-y divide-line">
              {policies.filter((p) => p.category === cat).map((p) => {
                const file = fileOf(p.fileId);
                const ack = p.acks[0];
                const acked = ackCounts.find((c) => c.policyId === p.id)?._count._all ?? 0;
                return (
                  <li key={p.id} className="flex flex-wrap items-start gap-x-4 gap-y-3 px-5 py-4">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><FileText className="h-[18px] w-[18px]" /></span>
                    <div className="min-w-0 flex-1 basis-64">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/documents/policies/${p.id}`} className="font-medium text-ink hover:text-brand-700">{p.title}</Link>
                        {p.requiresAck && (ack
                          ? <Badge tone="green"><CheckCircle2 className="mr-1 h-3 w-3" />Acknowledged</Badge>
                          : me ? <Badge tone="amber">Acknowledgement needed</Badge> : <Badge tone="gray">Requires acknowledgement</Badge>)}
                      </div>
                      {p.description && <p className="mt-0.5 text-[13px] text-muted">{p.description}</p>}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                        {file && <a href={`/api/files/${file.id}?download`} className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"><Paperclip className="h-3.5 w-3.5" />{file.name} ({fileSize(file.size)})</a>}
                        {ack && <span>You acknowledged on {fmtDateTime(ack.ackAt, tz)}</span>}
                        {admin && p.requiresAck && (
                          <Link href={`/documents/policies/${p.id}`} className="inline-flex items-center gap-2 hover:text-brand-700">
                            <span className="inline-block w-16"><Progress value={headcount ? (acked / headcount) * 100 : 0} /></span>{acked} of {headcount} acknowledged
                          </Link>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {p.requiresAck && me && !ack && <ActionButton action={acknowledgePolicy.bind(null, p.id)} variant="primary" confirm={`Confirm that you have read and understood "${p.title}"?`}>Acknowledge</ActionButton>}
                      <LinkButton href={`/documents/policies/${p.id}`} size="sm" variant="outline">{p.body ? "Read" : "Open"}</LinkButton>
                      {admin && (
                        <>
                          <Modal trigger={<Button variant="ghost" size="icon" title="Edit" aria-label="Edit document"><Pencil className="h-4 w-4" /></Button>} title="Edit document" size="lg">
                            <ActionForm action={savePolicy} submitLabel="Save changes" resetOnSuccess={false}><PolicyFields policy={p} fileName={file?.name} /></ActionForm>
                          </Modal>
                          <ActionButton action={deletePolicy.bind(null, p.id)} variant="ghost" size="icon" title="Delete" confirm={`Delete "${p.title}" and its acknowledgement records?`}><Trash2 className="h-4 w-4" /></ActionButton>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Section>
        ))
      )}
    </div>
  );
}

// ───────────────────────── My letters ─────────────────────────

async function MyLetters({ s, me }: { s: Session; me: string }) {
  const letters = await db.letter.findMany({ where: { companyId: s.companyId, employeeId: me }, orderBy: { issuedAt: "desc" } });
  return (
    <Section title="My letters" description="Official letters issued to you. Open one to print it or save it as a PDF." padded={false}>
      {letters.length === 0 ? (
        <EmptyState icon={<Mail />} title="No letters yet" description="Letters issued to you by HR, such as employment verification or confirmation letters, will appear here. Need one? Raise a helpdesk ticket." action={<LinkButton href="/helpdesk" variant="outline">Go to helpdesk</LinkButton>} />
      ) : (
        <Table>
          <THead><TR><TH>Letter</TH><TH>Issued on</TH><TH>Issued by</TH><TH /></TR></THead>
          <TBody>
            {letters.map((l) => (
              <TR key={l.id}>
                <TD><Link href={`/documents/letters/${l.id}`} className="inline-flex items-center gap-2 font-medium text-ink hover:text-brand-700"><FileSignature className="h-4 w-4 text-brand-600" />{l.title}</Link></TD>
                <TD className="whitespace-nowrap">{fmtDateTime(l.issuedAt, s.company.timezone)}</TD>
                <TD className="text-muted">{l.issuedByName ?? "HR"}</TD>
                <TD className="text-right"><LinkButton href={`/documents/letters/${l.id}`} size="sm" variant="outline">Open</LinkButton></TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Section>
  );
}

// ───────────────────────── Letters (admin) ─────────────────────────

async function Letters({ s, sp }: { s: Session; sp: SP }) {
  const q = (sp.q ?? "").trim();
  const page = Math.max(1, Number(sp.page) || 1);
  const where: Prisma.LetterWhereInput = {
    companyId: s.companyId,
    ...(q ? {
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { employee: { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }] } },
      ],
    } : {}),
  };
  const [total, letters, employees, templates] = await Promise.all([
    db.letter.count({ where }),
    db.letter.findMany({
      where, orderBy: { issuedAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      include: { employee: { select: { firstName: true, lastName: true, code: true, avatarFileId: true } }, template: { select: { name: true } } },
    }),
    db.employee.findMany({ where: { companyId: s.companyId }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true, code: true, status: true } }),
    db.letterTemplate.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const issue = (
    <Modal trigger={<Button><Plus className="h-4 w-4" />Issue letter</Button>} title="Issue a letter" size="xl" description="Pick the employee and a template, review the generated text, then issue it.">
      {templates.length === 0 ? (
        <EmptyState icon={<FileText />} title="No letter templates" description="Create a template first, then come back to issue a letter." action={<LinkButton href="/documents?tab=templates">Go to templates</LinkButton>} />
      ) : employees.length === 0 ? (
        <EmptyState icon={<FileText />} title="No employees yet" description="Add an employee before issuing a letter." />
      ) : (
        <IssueLetterForm
          employees={employees.map((e) => ({ id: e.id, label: `${fullName(e)} (${e.code})${e.status === "RESIGNED" || e.status === "TERMINATED" ? " — former employee" : ""}` }))}
          templates={templates} />
      )}
    </Modal>
  );
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <FilterBar>
          <input type="hidden" name="tab" value="letters" />
          <Input name="q" defaultValue={q} placeholder="Search employee or letter title" className="w-full sm:w-72" aria-label="Search letters" />
          <Button type="submit" variant="outline">Search</Button>
          {q && <LinkButton href="/documents?tab=letters" variant="ghost">Clear</LinkButton>}
        </FilterBar>
        <div className="mb-4">{issue}</div>
      </div>
      <Section padded={false}>
        {letters.length === 0 ? (
          <EmptyState icon={<FileSignature />} title={q ? "No letters match your search" : "No letters issued yet"} description={q ? "Try another name or title." : "Issue experience, verification, confirmation or warning letters from your templates."} action={!q ? issue : undefined} />
        ) : (
          <Table>
            <THead><TR><TH>Employee</TH><TH>Letter</TH><TH>Template</TH><TH>Issued</TH><TH>Issued by</TH><TH /></TR></THead>
            <TBody>
              {letters.map((l) => (
                <TR key={l.id}>
                  <TD><Person name={fullName(l.employee)} sub={l.employee.code} src={l.employee.avatarFileId ? `/api/files/${l.employee.avatarFileId}` : null} size={28} /></TD>
                  <TD><Link href={`/documents/letters/${l.id}`} className="font-medium text-ink hover:text-brand-700">{l.title}</Link></TD>
                  <TD className="text-muted">{l.template?.name ?? "—"}</TD>
                  <TD className="whitespace-nowrap">{fmtDateTime(l.issuedAt, s.company.timezone)}</TD>
                  <TD className="text-muted">{l.issuedByName ?? "—"}</TD>
                  <TD>
                    <div className="flex items-center justify-end gap-1">
                      <LinkButton href={`/documents/letters/${l.id}`} size="sm" variant="outline">Open</LinkButton>
                      <ActionButton action={deleteLetter.bind(null, l.id)} variant="ghost" size="icon" title="Delete letter" confirm={`Delete "${l.title}" issued to ${fullName(l.employee)}? The employee will no longer see it.`}><Trash2 className="h-4 w-4" /></ActionButton>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pager base="/documents" page={page} pageSize={PAGE_SIZE} total={total} params={{ tab: "letters", q }} />
      </Section>
    </>
  );
}

// ───────────────────────── Templates (admin) ─────────────────────────

async function Templates({ s }: { s: Session }) {
  const templates = await db.letterTemplate.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" }, include: { _count: { select: { letters: true } } } });
  const create = (
    <Modal trigger={<Button><Plus className="h-4 w-4" />New template</Button>} title="New letter template" size="xl">
      <ActionForm action={saveTemplate} submitLabel="Create template"><TemplateFields /></ActionForm>
    </Modal>
  );
  return (
    <div className="grid items-start gap-5 lg:grid-cols-3">
      <Section className="lg:col-span-2" title="Letter templates" description="Reusable wording for the letters you issue." actions={create} padded={false}>
        {templates.length === 0 ? (
          <EmptyState icon={<FileText />} title="No templates yet" description="Create a template for each kind of letter you issue." action={create} />
        ) : (
          <ul className="divide-y divide-line">
            {templates.map((t) => (
              <li key={t.id} className="flex items-start gap-3 px-5 py-4">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><FileSignature className="h-[18px] w-[18px]" /></span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-ink">{t.name}</div>
                  <p className="mt-0.5 line-clamp-2 text-[13px] text-muted">{t.body.replace(/\s+/g, " ")}</p>
                  <div className="mt-1 text-xs text-muted">{t._count.letters} letter{t._count.letters === 1 ? "" : "s"} issued</div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Modal trigger={<Button variant="outline" size="sm">Edit</Button>} title="Edit letter template" size="xl">
                    <ActionForm action={saveTemplate} submitLabel="Save changes" resetOnSuccess={false}><TemplateFields template={t} /></ActionForm>
                  </Modal>
                  <ActionButton action={deleteTemplate.bind(null, t.id)} variant="ghost" size="icon" title="Delete template" confirm={`Delete the template "${t.name}"? Letters already issued are kept.`}><Trash2 className="h-4 w-4" /></ActionButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Placeholders" description="Replaced with real data when a letter is issued.">
        <PlaceholderList />
        <p className="mt-3 border-t border-line pt-3 text-xs text-muted">Missing data (for example no exit date) is left as a blank line for you to fill in before issuing.</p>
      </Section>
    </div>
  );
}
