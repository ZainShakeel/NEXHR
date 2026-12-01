import Link from "next/link";
import { Megaphone, Pin } from "lucide-react";
import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { timeAgo } from "@/lib/dates";
import { Badge, Section } from "@/components/ui";
import { visibleAnnouncementsWhere } from "./query";

/**
 * Compact list of the latest announcements the signed-in user can see (pinned first).
 * Renders nothing when there are none. Used on the dashboard: <LatestAnnouncements limit={3} />
 */
export async function LatestAnnouncements({ limit = 3 }: { limit?: number }) {
  const s = await getSession();
  if (!s) return null;
  const items = await db.announcement.findMany({
    where: await visibleAnnouncementsWhere(s),
    orderBy: [{ pinned: "desc" }, { publishAt: "desc" }],
    take: Math.max(1, Math.min(20, Math.floor(limit) || 3)),
    include: { department: { select: { name: true } } },
  });
  if (items.length === 0) return null;
  return (
    <Section title="Announcements" padded={false} actions={<Link href="/announcements" className="text-[13px] font-medium text-brand-700 hover:underline">View all</Link>}>
      <ul className="divide-y divide-line">
        {items.map((a) => (
          <li key={a.id}>
            <Link href={`/announcements#a-${a.id}`} className="flex gap-3 px-5 py-3.5 hover:bg-canvas/50">
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">{a.pinned ? <Pin className="h-4 w-4" /> : <Megaphone className="h-4 w-4" />}</span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium text-ink">{a.title}</span>
                  {a.department && <Badge tone="blue">{a.department.name}</Badge>}
                </span>
                <span className="mt-0.5 line-clamp-2 block text-[13px] text-muted">{a.body}</span>
                <span className="mt-1 block text-xs text-muted">{a.authorName ? `${a.authorName} · ` : ""}{timeAgo(a.publishAt)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
