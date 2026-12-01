import { CalendarClock, Megaphone, Pencil, Pin, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { dayOf, fmtDateTime, timeAgo, timeInTz, ymd } from "@/lib/dates";
import { cn } from "@/lib/format";
import { Avatar, Badge, Button, Card, Checkbox, EmptyState, Field, FormGrid, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, Modal } from "@/components/ui/client";
import { visibleAnnouncementsWhere } from "@/components/announcements/query";
import { deleteAnnouncement, saveAnnouncement } from "./actions";

export const metadata = { title: "Announcements" };

type Row = { id: string; title: string; body: string; departmentId: string | null; pinned: boolean; publishAt: Date; expiresAt: Date | null };

/** Value for <input type="datetime-local"> showing the instant in the company timezone. */
const localInput = (d: Date | null | undefined, tz: string) => (d ? `${ymd(dayOf(d, tz))}T${timeInTz(d, tz)}` : "");

function AnnouncementFields({ a, departments, tz }: { a?: Row; departments: { id: string; name: string }[]; tz: string }) {
  return (
    <>
      {a && <input type="hidden" name="id" value={a.id} />}
      <Field label="Title" required><Input name="title" required maxLength={200} defaultValue={a?.title} placeholder="e.g. Office closed on Friday for Eid" /></Field>
      <Field label="Message" required hint="Plain text. Line breaks are kept."><Textarea name="body" rows={7} required defaultValue={a?.body} /></Field>
      <FormGrid>
        <Field label="Audience">
          <Select name="departmentId" defaultValue={a?.departmentId ?? ""}>
            <option value="">Whole company</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name} department</option>)}
          </Select>
        </Field>
        <div className="flex items-end pb-2"><Checkbox name="pinned" defaultChecked={a?.pinned} label="Pin to the top" /></div>
        <Field label="Publish at" hint={a ? `Company time (${tz})` : "Leave empty to publish now. A future time schedules it."}>
          <Input type="datetime-local" name="publishAt" defaultValue={localInput(a?.publishAt, tz)} />
        </Field>
        <Field label="Expires at" hint="Optional. Hidden from employees after this time.">
          <Input type="datetime-local" name="expiresAt" defaultValue={localInput(a?.expiresAt, tz)} />
        </Field>
      </FormGrid>
    </>
  );
}

export default async function AnnouncementsPage() {
  const s = await requireSession();
  const admin = isAdmin(s);
  const tz = s.company.timezone;
  const now = new Date();
  const [items, departments] = await Promise.all([
    db.announcement.findMany({
      where: admin ? { companyId: s.companyId } : await visibleAnnouncementsWhere(s, now),
      include: { department: { select: { name: true } } },
      orderBy: [{ pinned: "desc" }, { publishAt: "desc" }],
      take: 200,
    }),
    admin ? db.department.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
  ]);
  // Admins also see scheduled and expired posts: keep what employees see on top.
  const state = (a: Row) => (a.publishAt > now ? "SCHEDULED" : a.expiresAt && a.expiresAt <= now ? "EXPIRED" : "LIVE");
  const rank = { LIVE: 0, SCHEDULED: 1, EXPIRED: 2 } as const;
  const feed = admin ? [...items].sort((a, b) => rank[state(a)] - rank[state(b)]) : items;

  const create = admin && (
    <Modal trigger={<Button><Plus className="h-4 w-4" />New announcement</Button>} title="New announcement" size="lg" description="Everyone in the audience is notified as soon as it is published.">
      <ActionForm action={saveAnnouncement} submitLabel="Publish"><AnnouncementFields departments={departments} tz={tz} /></ActionForm>
    </Modal>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Announcements" description={admin ? "Company news and notices. Scheduled and expired posts are visible to admins only." : "Company news and notices."} actions={create} />
      {feed.length === 0 ? (
        <Card><EmptyState icon={<Megaphone />} title="No announcements yet" description={admin ? "Share news, policy updates or reminders with the whole company or one department." : "News and notices from your company will appear here."} action={create} /></Card>
      ) : (
        <div className="space-y-4">
          {feed.map((a) => {
            const st = state(a);
            return (
              <Card key={a.id} id={`a-${a.id}`} className={cn("scroll-mt-24 p-5", a.pinned && st === "LIVE" && "border-brand-200 bg-brand-50/30", st !== "LIVE" && "bg-canvas/40")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {a.pinned && <Badge tone="brand"><Pin className="mr-1 h-3 w-3" />Pinned</Badge>}
                      {st === "SCHEDULED" && <Badge tone="blue"><CalendarClock className="mr-1 h-3 w-3" />Scheduled</Badge>}
                      {st === "EXPIRED" && <Badge tone="red">Expired</Badge>}
                      <Badge tone={a.department ? "purple" : "gray"}>{a.department ? `${a.department.name} department` : "Whole company"}</Badge>
                    </div>
                    <h2 className="mt-2 text-base font-semibold text-ink">{a.title}</h2>
                  </div>
                  {admin && (
                    <div className="flex shrink-0 items-center gap-1">
                      <Modal trigger={<Button variant="ghost" size="icon" title="Edit" aria-label="Edit announcement"><Pencil className="h-4 w-4" /></Button>} title="Edit announcement" size="lg" description="Editing does not send a new notification.">
                        <ActionForm action={saveAnnouncement} submitLabel="Save changes" resetOnSuccess={false}><AnnouncementFields a={a} departments={departments} tz={tz} /></ActionForm>
                      </Modal>
                      <ActionButton action={deleteAnnouncement.bind(null, a.id)} variant="ghost" size="icon" title="Delete" confirm="Delete this announcement for everyone?"><Trash2 className="h-4 w-4" /></ActionButton>
                    </div>
                  )}
                </div>
                <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-ink">{a.body}</p>
                <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line pt-3 text-xs text-muted">
                  <Avatar name={a.authorName ?? s.company.name} size={22} />
                  <span className="font-medium text-ink">{a.authorName ?? s.company.name}</span>
                  <span>·</span>
                  <span title={fmtDateTime(a.publishAt, tz)}>{st === "SCHEDULED" ? `Publishes ${fmtDateTime(a.publishAt, tz)}` : `${timeAgo(a.publishAt)} · ${fmtDateTime(a.publishAt, tz)}`}</span>
                  {admin && a.expiresAt && <><span>·</span><span>{st === "EXPIRED" ? "Expired" : "Expires"} {fmtDateTime(a.expiresAt, tz)}</span></>}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
