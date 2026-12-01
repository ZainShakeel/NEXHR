/** Starts the in-process automation scheduler when the Node server boots (disable with ENABLE_SCHEDULER=0). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.ENABLE_SCHEDULER === "0") return;
  const g = globalThis as unknown as { __nexhrScheduler?: NodeJS.Timeout };
  if (g.__nexhrScheduler) return;
  const { tick } = await import("./lib/automation");
  const { JOBS } = await import("./lib/automation/jobs");
  let busy = false;
  const go = async () => {
    if (busy) return;
    busy = true;
    try { await tick(JOBS); } catch (e) { console.error("[scheduler]", e); } finally { busy = false; }
  };
  g.__nexhrScheduler = setInterval(go, 5 * 60_000);
  setTimeout(go, 20_000);
}
