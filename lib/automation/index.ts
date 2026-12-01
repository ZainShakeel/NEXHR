/**
 * Automation engine. Each job is idempotent and runs for every active company.
 * Triggers: in-process scheduler (instrumentation.ts), /api/cron/[job] (external cron), or "Run now" in Settings → Automation.
 *
 * To add a job: create lib/automation/jobs/<name>.ts exporting `const job: AutomationJob`, then list it in ./jobs/index.ts.
 */
import { db } from "../db";

export interface AutomationJob {
  /** Stable id, e.g. "attendance.finalize" */
  id: string;
  name: string;
  description: string;
  /** Human schedule shown in the UI */
  schedule: string;
  /** Minimum minutes between automatic runs (the scheduler ticks every 5 minutes) */
  everyMinutes: number;
  /** Local hour (0-23, company-agnostic server clock in Asia/Karachi) before which a daily job should not run */
  notBeforeHour?: number;
  /** Runs for one company; returns a short summary (or nothing when there was nothing to do). */
  run: (company: { id: string; name: string; timezone: string }) => Promise<string | void>;
}

export async function runJob(job: AutomationJob, trigger: "SCHEDULER" | "MANUAL" | "CRON", onlyCompanyId?: string) {
  const started = await db.automationRun.create({ data: { job: job.id, status: "RUNNING", trigger } });
  const notes: string[] = [];
  let status = "SUCCESS";
  try {
    const companies = await db.company.findMany({
      where: { status: { in: ["ACTIVE", "TRIAL"] }, ...(onlyCompanyId ? { id: onlyCompanyId } : {}) },
      select: { id: true, name: true, timezone: true },
    });
    for (const c of companies) {
      try {
        const r = await job.run(c);
        if (r) notes.push(companies.length > 1 ? `${c.name}: ${r}` : r);
      } catch (e) {
        status = "FAILED";
        notes.push(`${c.name}: ERROR ${String((e as Error)?.message ?? e).slice(0, 200)}`);
        console.error(`[automation:${job.id}]`, e);
      }
    }
  } catch (e) {
    status = "FAILED";
    notes.push(String(e).slice(0, 300));
  }
  const summary = notes.join(" · ").slice(0, 1500) || "Nothing to do";
  await db.automationRun.update({ where: { id: started.id }, data: { status, summary, finishedAt: new Date() } });
  return { status, summary };
}

/** Called every few minutes by the scheduler: runs each job whose interval has elapsed. */
export async function tick(jobs: AutomationJob[]) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  for (const job of jobs) {
    if (job.notBeforeHour != null && hour < job.notBeforeHour) continue;
    const last = await db.automationRun.findFirst({ where: { job: job.id, trigger: { not: "MANUAL" } }, orderBy: { startedAt: "desc" } });
    if (last && Date.now() - last.startedAt.getTime() < job.everyMinutes * 60_000) continue;
    await runJob(job, "SCHEDULER");
  }
}
