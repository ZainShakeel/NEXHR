"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogIn, LogOut } from "lucide-react";
import { buttonClass } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { punchIn, punchOut } from "@/lib/attendance/actions";

/** Wall clock in the company timezone, ticking every second. `initial` is the server-rendered value. */
export function LiveClock({ tz, initial }: { tz: string; initial: string }) {
  const [text, setText] = useState(initial);
  useEffect(() => {
    const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const tick = () => setText(f.format(new Date()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [tz]);
  return <span className="tabular-nums" suppressHydrationWarning>{text}</span>;
}

const fmt = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return `${h}h ${String(m).padStart(2, "0")}m`; };
/** Time elapsed since check-in, refreshed every 20 seconds. */
export function LiveDuration({ since, initialMinutes }: { since: string; initialMinutes: number }) {
  const [min, setMin] = useState(initialMinutes);
  useEffect(() => {
    const start = new Date(since).getTime();
    const tick = () => setMin(Math.max(0, Math.floor((Date.now() - start) / 60_000)));
    tick();
    const id = setInterval(tick, 20_000);
    return () => clearInterval(id);
  }, [since]);
  return <span className="tabular-nums" suppressHydrationWarning>{fmt(min)}</span>;
}

/** Asks the browser for the current position; resolves to null when unavailable or denied. */
function locate(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(null);
    let done = false;
    const finish = (v: { lat: number; lng: number } | null) => { if (!done) { done = true; resolve(v); } };
    const guard = setTimeout(() => finish(null), 10_000);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(guard); finish({ lat: p.coords.latitude, lng: p.coords.longitude }); },
      () => { clearTimeout(guard); finish(null); },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
    );
  });
}

/** Primary punch button: gets the location (optional), then calls the server action. */
export function PunchButton({ phase, hybrid }: { phase: "IN" | "OUT"; hybrid: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [locating, setLocating] = useState(false);
  const [remote, setRemote] = useState(false);
  const busy = pending || locating;

  async function run() {
    if (phase === "OUT" && !window.confirm("Check out now? You can check in and out only once per day.")) return;
    setLocating(true);
    const pos = await locate();
    setLocating(false);
    start(async () => {
      const r = phase === "IN"
        ? await punchIn({ lat: pos?.lat, lng: pos?.lng, workMode: hybrid ? (remote ? "REMOTE" : "ONSITE") : null })
        : await punchOut({ lat: pos?.lat, lng: pos?.lng });
      if (r.ok) { toast(r.message ?? "Saved"); router.refresh(); }
      else toast(r.error ?? "Something went wrong", false);
    });
  }

  return (
    <div className="flex flex-col items-stretch gap-2 sm:items-end">
      <button type="button" onClick={run} disabled={busy} className={buttonClass(phase === "IN" ? "primary" : "danger", "lg", "min-w-40")}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : phase === "IN" ? <LogIn className="h-4 w-4" /> : <LogOut className="h-4 w-4" />}
        {locating ? "Getting location…" : phase === "IN" ? "Check in" : "Check out"}
      </button>
      {phase === "IN" && hybrid && (
        <label className="inline-flex items-center gap-2 text-[13px] text-muted">
          <input type="checkbox" checked={remote} onChange={(e) => setRemote(e.target.checked)} className="h-4 w-4 rounded border-line accent-brand-600" />
          Working remotely today
        </label>
      )}
    </div>
  );
}
