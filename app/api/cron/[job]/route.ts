import { runJob } from "@/lib/automation";
import { JOBS } from "@/lib/automation/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** External trigger for automation jobs: GET /api/cron/all or /api/cron/<job-id> with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: Request, { params }: { params: Promise<{ job: string }> }) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const { job } = await params;
  const jobs = job === "all" ? JOBS : JOBS.filter((j) => j.id === job);
  if (!jobs.length) return Response.json({ error: "Unknown job" }, { status: 404 });
  const results: Record<string, unknown> = {};
  for (const j of jobs) results[j.id] = await runJob(j, "CRON");
  return Response.json({ ok: true, results });
}
