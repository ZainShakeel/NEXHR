"use server";
import { revalidatePath } from "next/cache";
import { act, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit } from "@/lib/notify";
import { runJob } from "@/lib/automation";
import { JOBS } from "@/lib/automation/jobs";

/** Runs one automation job right now, for the caller's company only. */
export async function runJobNow(jobId: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const job = JOBS.find((j) => j.id === jobId);
    if (!job) throw new UserError("Unknown automation job.");
    const r = await runJob(job, "MANUAL", s.companyId);
    // AutomationRun rows are platform-wide, so the company's own manual runs are kept in its audit trail.
    await audit(s, r.status === "SUCCESS" ? "JOB_RUN" : "JOB_FAILED", "AutomationJob", job.id, `${job.name}: ${r.summary}`.slice(0, 1000));
    revalidatePath("/settings/automation");
    if (r.status !== "SUCCESS") throw new UserError(`${job.name} failed: ${r.summary.slice(0, 200)}`);
    return `${job.name}: ${r.summary.slice(0, 160)}`;
  });
}
