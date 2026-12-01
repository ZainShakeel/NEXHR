import Link from "next/link";
import { Bell } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { timeAgo } from "@/lib/dates";
import { cn } from "@/lib/format";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { markAllRead } from "./actions";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const s = await requireSession();
  const items = await db.notification.findMany({ where: { userId: s.userId }, orderBy: { createdAt: "desc" }, take: 100 });
  const unread = items.filter((i) => !i.readAt).length;
  return (
    <div className="max-w-3xl">
      <PageHeader title="Notifications" description={unread ? `${unread} unread` : "You are all caught up"} actions={unread > 0 && <ActionButton action={markAllRead}>Mark all as read</ActionButton>} />
      <Card>
        {items.length === 0 ? <EmptyState icon={<Bell />} title="No notifications yet" description="Approvals, reminders and updates will appear here." /> : (
          <ul className="divide-y divide-line">
            {items.map((n) => {
              const body = (
                <div className="flex gap-3 px-5 py-3.5">
                  <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : n.type === "WARNING" ? "bg-amber-500" : n.type === "ACTION" ? "bg-sky-500" : "bg-brand-500")} />
                  <div className="min-w-0 flex-1">
                    <div className={cn("text-sm", n.readAt ? "text-ink" : "font-semibold text-ink")}>{n.title}</div>
                    {n.body && <div className="text-[13px] text-muted">{n.body}</div>}
                  </div>
                  <span className="shrink-0 text-xs text-muted">{timeAgo(n.createdAt)}</span>
                </div>
              );
              return <li key={n.id} className="hover:bg-canvas/50">{n.link ? <Link href={n.link}>{body}</Link> : body}</li>;
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
