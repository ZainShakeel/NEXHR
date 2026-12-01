import type { AutomationJob } from "..";
import { db } from "../../db";
import { addDays, diffDays, fmtDate, today } from "../../dates";
import { fullName } from "../../format";

type Note = { title: string; body?: string; link?: string; type?: "INFO" | "SUCCESS" | "WARNING" | "ACTION" };
const WORKING = ["ACTIVE", "PROBATION", "NOTICE_PERIOD"] as const;

/** "in 7 days" / "today" / "3 days ago" for a date relative to today. */
function when(days: number) {
  return days === 0 ? "today" : days > 0 ? `in ${days} day${days === 1 ? "" : "s"}` : `${-days} day${days === -1 ? "" : "s"} ago`;
}
/** Month/day match for yearly events; 29 Feb is observed on 28 Feb in non-leap years. */
function isAnniversaryToday(d: Date, now: Date) {
  const m = d.getUTCMonth(), day = d.getUTCDate();
  if (m === now.getUTCMonth() && day === now.getUTCDate()) return true;
  const leap = new Date(Date.UTC(now.getUTCFullYear(), 1, 29)).getUTCMonth() === 1;
  return m === 1 && day === 29 && !leap && now.getUTCMonth() === 1 && now.getUTCDate() === 28;
}

/**
 * Daily HR reminders. Idempotent in two ways: reminders fire only on exact day offsets (e.g. 7 days before / on the day),
 * and a notification with the same title + link is never sent twice to the same user within 20 hours (covers manual re-runs).
 */
const reminders: AutomationJob = {
  id: "people.reminders",
  name: "People reminders",
  description: "Probation and contract endings, expiring employee documents, birthdays and work anniversaries.",
  schedule: "Daily at 8:00 AM",
  everyMinutes: 1440,
  notBeforeHour: 8,
  async run(company) {
    const companyId = company.id;
    const now = today(company.timezone);
    const since = new Date(Date.now() - 20 * 3600_000);
    const admins = (await db.user.findMany({ where: { companyId, isActive: true, role: { in: ["OWNER", "HR_ADMIN"] } }, select: { id: true } })).map((u) => u.id);

    let sent = 0;
    async function send(userIds: (string | null | undefined)[], n: Note) {
      const ids = [...new Set(userIds.filter(Boolean) as string[])];
      if (!ids.length) return;
      const already = await db.notification.findMany({ where: { userId: { in: ids }, title: n.title, link: n.link ?? null, createdAt: { gte: since } }, select: { userId: true } });
      const skip = new Set(already.map((a) => a.userId));
      const fresh = ids.filter((id) => !skip.has(id));
      if (!fresh.length) return;
      await db.notification.createMany({ data: fresh.map((userId) => ({ userId, title: n.title, body: n.body, link: n.link, type: n.type ?? "INFO" })) });
      sent += fresh.length;
    }

    const person = { id: true, firstName: true, lastName: true, code: true, userId: true, manager: { select: { userId: true } } } as const;

    // ── Probation: 7 days before, on the day, then weekly while still on probation ──
    const probation = await db.employee.findMany({
      where: { companyId, status: "PROBATION", probationEndDate: { not: null, lte: addDays(now, 7) } },
      select: { ...person, probationEndDate: true },
    });
    let probations = 0;
    for (const e of probation) {
      const left = diffDays(e.probationEndDate!, now);
      if (!(left === 7 || left === 0 || (left < 0 && -left % 7 === 0))) continue;
      probations++;
      await send([...admins, e.manager?.userId], {
        title: left >= 0 ? `Probation of ${fullName(e)} ends ${when(left)}` : `Probation of ${fullName(e)} ended ${when(left)} - confirmation pending`,
        body: `${e.code} · probation end date ${fmtDate(e.probationEndDate)}. Confirm the employee from the Job & history tab.`,
        link: `/people/${e.id}?tab=job`, type: left > 0 ? "INFO" : "ACTION",
      });
    }

    // ── Contracts: 30 and 7 days before, and on the day ──
    const contractDays = [30, 7, 0];
    const contracts = await db.employee.findMany({
      where: { companyId, status: { in: [...WORKING] }, contractEndDate: { in: contractDays.map((d) => addDays(now, d)) } },
      select: { ...person, contractEndDate: true },
    });
    for (const e of contracts) {
      const left = diffDays(e.contractEndDate!, now);
      await send([...admins, e.manager?.userId], {
        title: `Contract of ${fullName(e)} ends ${when(left)}`,
        body: `${e.code} · contract end date ${fmtDate(e.contractEndDate)}. Renew the contract or start offboarding.`,
        link: `/people/${e.id}`, type: left <= 7 ? "ACTION" : "WARNING",
      });
    }

    // ── Employee documents: 30 and 7 days before expiry, and on the day ──
    const docs = await db.employeeDocument.findMany({
      where: { expiryDate: { in: contractDays.map((d) => addDays(now, d)) }, employee: { companyId, status: { in: [...WORKING] } } },
      select: { id: true, title: true, expiryDate: true, employee: { select: person } },
    });
    for (const d of docs) {
      const left = diffDays(d.expiryDate!, now);
      const e = d.employee;
      await send(admins, {
        title: `Document "${d.title}" of ${fullName(e)} expires ${when(left)}`, body: `${e.code} · expiry date ${fmtDate(d.expiryDate)}`,
        link: `/people/${e.id}?tab=documents`, type: "WARNING",
      });
      // Managers cannot open a report's documents, so they are pointed at the profile instead.
      await send([e.manager?.userId], { title: `Document "${d.title}" of ${fullName(e)} expires ${when(left)}`, body: "HR has been reminded to collect a renewed copy.", link: `/people/${e.id}`, type: "INFO" });
      await send([e.userId], { title: `Your document "${d.title}" expires ${when(left)}`, body: "Please upload a renewed copy.", link: "/me?tab=documents", type: "WARNING" });
    }

    // ── Birthdays and work anniversaries today ──
    const staff = await db.employee.findMany({ where: { companyId, status: { in: [...WORKING] } }, select: { id: true, firstName: true, lastName: true, userId: true, dateOfBirth: true, joinDate: true } });
    const birthdays = staff.filter((e) => e.dateOfBirth && isAnniversaryToday(e.dateOfBirth, now));
    const anniversaries = staff
      .map((e) => ({ e, years: now.getUTCFullYear() - e.joinDate.getUTCFullYear() }))
      .filter(({ e, years }) => years >= 1 && isAnniversaryToday(e.joinDate, now));
    for (const e of birthdays) {
      await send([e.userId], { title: `Happy birthday, ${e.firstName}!`, body: `Everyone at ${company.name} wishes you a wonderful day.`, link: "/me", type: "SUCCESS" });
    }
    for (const { e, years } of anniversaries) {
      await send([e.userId], { title: `Happy work anniversary, ${e.firstName}!`, body: `Today marks ${years} year${years === 1 ? "" : "s"} with ${company.name}. Thank you for everything you do.`, link: "/me?tab=job", type: "SUCCESS" });
    }
    const stamp = fmtDate(now);
    if (birthdays.length) {
      await send(admins, { title: `Birthdays today (${stamp}): ${birthdays.length}`, body: birthdays.map(fullName).join(", ").slice(0, 400), link: "/people", type: "INFO" });
    }
    if (anniversaries.length) {
      await send(admins, { title: `Work anniversaries today (${stamp}): ${anniversaries.length}`, body: anniversaries.map(({ e, years }) => `${fullName(e)} (${years} yr${years === 1 ? "" : "s"})`).join(", ").slice(0, 400), link: "/people", type: "INFO" });
    }

    const parts = [
      probations && `${probations} probation`, contracts.length && `${contracts.length} contract`, docs.length && `${docs.length} document`,
      birthdays.length && `${birthdays.length} birthday`, anniversaries.length && `${anniversaries.length} anniversary`,
    ].filter(Boolean);
    if (!parts.length) return;
    return `${parts.join(", ")} reminder(s); ${sent} notification(s) sent`;
  },
};

/** Automation jobs owned by the people module. */
export const peopleJobs: AutomationJob[] = [reminders];
