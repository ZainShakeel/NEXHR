import type { AutomationJob } from "..";
import { db } from "../../db";
import { getDayMatrix } from "../../calendar";
import { addDays, fmtDate, today, zonedTime } from "../../dates";
import { notifyUsers } from "../../notify";
import { getDefaultShift, getPolicy, offDayResolver, recomputeAttendance, resolveShift, shiftWindow } from "../../attendance/engine";

const EMPLOYED = ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] as const;
const AUTO_NOTE = "Auto check-out";
const REMINDER_TITLE = "Reminder: you have not checked in today";

/**
 * Nightly close of the last 3 completed days: auto check-out of forgotten punches (when enabled),
 * then a one-time "marked absent" notice for yesterday.
 */
const finalize: AutomationJob = {
  id: "attendance.finalize",
  name: "Finalize attendance",
  description: "Closes forgotten check-outs at the shift end time and tells employees who were marked absent yesterday.",
  schedule: "Daily after 1:00 AM",
  everyMinutes: 1440,
  notBeforeHour: 1,
  async run(company) {
    const tz = company.timezone;
    const t = today(tz);
    const from = addDays(t, -3), yesterday = addDays(t, -1);
    const now = new Date();
    const [policy, fallback] = await Promise.all([getPolicy(company.id), getDefaultShift(company.id)]);
    const notes: string[] = [];

    if (policy.autoCheckoutEnabled) {
      const open = await db.attendance.findMany({
        where: { companyId: company.id, date: { gte: from, lte: yesterday }, checkIn: { not: null }, checkOut: null },
        include: { employee: { select: { branchId: true, shift: true } } },
      });
      if (open.length) {
        const isOff = await offDayResolver(company.id, from, yesterday, policy);
        let closed = 0;
        for (const row of open) {
          const shift = resolveShift(row.employee.shift, fallback);
          const { end } = shiftWindow(row.date, shift, tz);
          if (end > now) continue; // night shift still running
          // Checked in after the shift had already ended: close with no worked time.
          const checkOut = end > row.checkIn! ? end : row.checkIn!;
          const c = recomputeAttendance({ day: row.date, checkIn: row.checkIn!, checkOut, shift, policy, tz, isOffDay: isOff(row.date, row.employee.branchId) });
          await db.attendance.update({
            where: { id: row.id },
            data: { checkOut, ...c, overtimeApproved: false, source: "AUTO", note: row.note ? (row.note.includes(AUTO_NOTE) ? row.note : `${row.note} · ${AUTO_NOTE}`) : AUTO_NOTE },
          });
          closed++;
        }
        if (closed) notes.push(`${closed} auto check-out${closed === 1 ? "" : "s"}`);
      }
    }

    // Absent notice for yesterday — once per employee (same title is never sent twice).
    const matrix = await getDayMatrix(company.id, { from: yesterday, to: yesterday });
    const absentIds = [...matrix.entries()].filter(([, days]) => days[0]?.code === "A").map(([id]) => id);
    if (absentIds.length) {
      const title = `You were marked absent on ${fmtDate(yesterday)}`;
      const emps = await db.employee.findMany({ where: { companyId: company.id, id: { in: absentIds }, status: { in: [...EMPLOYED] }, userId: { not: null } }, select: { userId: true } });
      const userIds = emps.map((e) => e.userId!);
      const already = userIds.length ? await db.notification.findMany({ where: { userId: { in: userIds }, title }, select: { userId: true } }) : [];
      const done = new Set(already.map((n) => n.userId));
      const targets = userIds.filter((id) => !done.has(id));
      if (targets.length) {
        await notifyUsers(targets, {
          title, body: "No check-in or approved leave was found for that day. If you worked, request a correction from the Attendance page.",
          link: "/attendance?tab=my", type: "WARNING",
        });
        notes.push(`${targets.length} absence notice${targets.length === 1 ? "" : "s"}`);
      }
    }
    return notes.join(", ") || undefined;
  },
};

/** Hourly: reminds people expected today who have not checked in an hour after their shift started (once a day). */
const missedCheckIn: AutomationJob = {
  id: "attendance.missedCheckIn",
  name: "Missed check-in reminder",
  description: "Reminds employees who are expected at work today and have not checked in an hour after their shift started.",
  schedule: "Every hour on working days",
  everyMinutes: 60,
  async run(company) {
    const tz = company.timezone;
    const t = today(tz);
    const now = new Date();
    const matrix = await getDayMatrix(company.id, { from: t, to: t });
    // Expected today: working day, no punch or manual row, and no approved leave.
    const expected = [...matrix.entries()].filter(([, days]) => {
      const d = days[0];
      return d && d.isWorkingDay && d.code === "-" && !d.attendance && !d.leave;
    }).map(([id]) => id);
    if (!expected.length) return;

    const [emps, fallback] = await Promise.all([
      db.employee.findMany({ where: { companyId: company.id, id: { in: expected }, status: { in: [...EMPLOYED] }, userId: { not: null } }, select: { userId: true, shift: true } }),
      getDefaultShift(company.id),
    ]);
    const due = emps.filter((e) => {
      const { start, end } = shiftWindow(t, resolveShift(e.shift, fallback), tz);
      return now.getTime() >= start.getTime() + 60 * 60_000 && now < end;
    }).map((e) => e.userId!);
    if (!due.length) return;

    const already = await db.notification.findMany({ where: { userId: { in: due }, title: REMINDER_TITLE, createdAt: { gte: zonedTime(t, "00:00", tz) } }, select: { userId: true } });
    const done = new Set(already.map((n) => n.userId));
    const targets = due.filter((id) => !done.has(id));
    if (!targets.length) return;
    await notifyUsers(targets, {
      title: REMINDER_TITLE, body: "Your shift has started. Check in now, or request a correction or leave if you are not working today.",
      link: "/attendance?tab=my", type: "ACTION",
    });
    return `${targets.length} reminder${targets.length === 1 ? "" : "s"} sent`;
  },
};

/** Automation jobs owned by the attendance module. */
export const attendanceJobs: AutomationJob[] = [finalize, missedCheckIn];
