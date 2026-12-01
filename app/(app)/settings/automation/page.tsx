import { Bot, Mail, Play } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { JOBS } from "@/lib/automation/jobs";
import { fmtDateTime, timeAgo } from "@/lib/dates";
import { Badge, EmptyState, PageHeader, Section, StatusBadge, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { runJobNow } from "./actions";

export const metadata = { title: "Automation" };

interface Run { key: string; job: string; status: string; trigger: string; at: Date; summary: string; by?: string | null }

export default async function AutomationPage() {
  const s = await requireAdmin();
  const tz = s.company.timezone;
  const jobIds = JOBS.map((j) => j.id);
  const [scheduled, manual, companies, emails] = await Promise.all([
    // Scheduler / cron runs cover every company; manual runs of other tenants are never read.
    jobIds.length ? db.automationRun.findMany({ where: { job: { in: jobIds }, trigger: { not: "MANUAL" } }, orderBy: { startedAt: "desc" }, take: 300 }) : [],
    db.auditLog.findMany({ where: { companyId: s.companyId, entity: "AutomationJob", action: { in: ["JOB_RUN", "JOB_FAILED"] } }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.company.count({ where: { status: { in: ["ACTIVE", "TRIAL"] } } }),
    db.emailLog.findMany({ where: { companyId: s.companyId }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);

  /** A platform-wide run summary lists every company; keep only this company's part. */
  const ownSummary = (summary: string | null) => {
    if (!summary || summary === "Nothing to do") return "Nothing to do";
    if (companies <= 1) return summary;
    const prefix = `${s.company.name}: `;
    const own = summary.split(" · ").filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length));
    return own.length ? own.join(" · ") : "Nothing to do";
  };
  const runs: Run[] = [
    ...scheduled.map((r) => {
      const summary = ownSummary(r.summary);
      // A failure elsewhere on the platform is not this company's failure.
      const status = r.status === "FAILED" && !summary.startsWith("ERROR") && companies > 1 ? "SUCCESS" : r.status;
      return { key: r.id, job: r.job, status, trigger: r.trigger, at: r.startedAt, summary };
    }),
    ...manual.map((a) => {
      const job = JOBS.find((j) => j.id === a.entityId);
      return { key: a.id, job: a.entityId ?? "", status: a.action === "JOB_FAILED" ? "FAILED" : "SUCCESS", trigger: "MANUAL", at: a.createdAt, summary: job && a.summary.startsWith(`${job.name}: `) ? a.summary.slice(job.name.length + 2) : a.summary, by: a.userName };
    }),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const lastOf = (id: string) => runs.find((r) => r.job === id);
  const nameOf = (id: string) => JOBS.find((j) => j.id === id)?.name ?? id;
  const history = runs.slice(0, 30);

  return (
    <div className="space-y-5">
      <PageHeader title="Automation" description="Background jobs that keep attendance, leave, payroll and reminders up to date without anyone lifting a finger." />

      <Section title="Jobs" description={`${JOBS.length} automation job${JOBS.length === 1 ? "" : "s"}`} padded={false}>
        {JOBS.length === 0 ? <EmptyState icon={<Bot />} title="No automation jobs are installed" description="Jobs appear here as soon as they are registered." /> : (
          <Table>
            <THead><tr><TH>Job</TH><TH>Schedule</TH><TH>Last run</TH><TH className="text-right">Run</TH></tr></THead>
            <TBody>
              {JOBS.map((j) => {
                const last = lastOf(j.id);
                return (
                  <TR key={j.id}>
                    <TD className="min-w-64"><div className="font-medium text-ink">{j.name}</div><div className="text-[13px] text-muted">{j.description}</div></TD>
                    <TD className="whitespace-nowrap text-muted">{j.schedule}</TD>
                    <TD className="min-w-56">
                      {last ? (
                        <>
                          <div className="flex flex-wrap items-center gap-2"><StatusBadge status={last.status} /><span className="whitespace-nowrap text-[13px] text-muted" title={fmtDateTime(last.at, tz)}>{timeAgo(last.at)}</span></div>
                          <div className="mt-1 line-clamp-2 text-[13px] text-muted">{last.summary}</div>
                        </>
                      ) : <span className="text-[13px] text-muted">Has not run yet</span>}
                    </TD>
                    <TD className="text-right"><ActionButton action={runJobNow.bind(null, j.id)} title={`Run "${j.name}" now for ${s.company.name}`}><Play className="h-3.5 w-3.5" />Run now</ActionButton></TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Section>

      <Section title="How scheduling works">
        <ul className="list-disc space-y-1.5 pl-5 text-[13px] text-muted">
          <li>While the NexHR server is running, a built-in scheduler checks every few minutes and runs each job when it is due. Nothing needs to be configured.</li>
          <li>On serverless or sleeping hosts, call <code className="rounded bg-canvas px-1.5 py-0.5 text-ink">/api/cron/all</code> from an external cron service with the header <code className="rounded bg-canvas px-1.5 py-0.5 text-ink">Authorization: Bearer CRON_SECRET</code> (the value of the <code className="rounded bg-canvas px-1.5 py-0.5 text-ink">CRON_SECRET</code> environment variable). A single job can be triggered with <code className="rounded bg-canvas px-1.5 py-0.5 text-ink">/api/cron/&lt;job-id&gt;</code>.</li>
          <li>Every job is safe to run more than once. "Run now" runs the job immediately for your company only.</li>
        </ul>
      </Section>

      <Section title="Recent runs" description="Latest 30 runs that covered your company" padded={false}>
        {history.length === 0 ? <EmptyState icon={<Bot />} title="No runs yet" description="Runs appear here once the scheduler has started or you run a job manually." /> : (
          <Table>
            <THead><tr><TH>When</TH><TH>Job</TH><TH>Trigger</TH><TH>Status</TH><TH>Summary</TH></tr></THead>
            <TBody>
              {history.map((r) => (
                <TR key={r.key}>
                  <TD className="whitespace-nowrap text-muted">{fmtDateTime(r.at, tz)}</TD>
                  <TD className="whitespace-nowrap font-medium text-ink">{nameOf(r.job)}</TD>
                  <TD><Badge tone={r.trigger === "MANUAL" ? "blue" : "gray"}>{r.trigger === "MANUAL" ? `Manual${r.by ? ` · ${r.by}` : ""}` : r.trigger === "CRON" ? "External cron" : "Scheduler"}</Badge></TD>
                  <TD><StatusBadge status={r.status} /></TD>
                  <TD className="min-w-64 text-[13px] text-muted">{r.summary}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      <Section title="E-mail log" description="Latest 50 e-mails generated for your company" padded={false}>
        <p className="border-b border-line bg-canvas/50 px-5 py-2.5 text-[13px] text-muted">
          E-mails are only delivered when the <code className="rounded bg-white px-1.5 py-0.5 text-ink">RESEND_API_KEY</code> environment variable is set. Without it they are recorded here with the status "Logged" so nothing is lost.
        </p>
        {emails.length === 0 ? <EmptyState icon={<Mail />} title="No e-mails yet" description="Invitations, password resets and reminders will be listed here." /> : (
          <ul className="divide-y divide-line">
            {emails.map((m) => (
              <li key={m.id}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-canvas/50 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 flex-1 basis-64">
                      <span className="block truncate text-sm font-medium text-ink">{m.subject}</span>
                      <span className="block truncate text-xs text-muted">To {m.to}</span>
                    </span>
                    <StatusBadge status={m.status} />
                    <span className="w-40 whitespace-nowrap text-right text-xs text-muted">{fmtDateTime(m.createdAt, tz)}</span>
                    <span className="text-xs font-medium text-brand-700 group-open:hidden">Show</span>
                    <span className="hidden text-xs font-medium text-brand-700 group-open:inline">Hide</span>
                  </summary>
                  <div className="px-5 pb-4">
                    {m.error && <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{m.error}</div>}
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas px-3 py-2.5 font-sans text-[13px] text-ink">{m.body}</pre>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
