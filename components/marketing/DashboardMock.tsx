/** A pure HTML/CSS illustration of the NexHR dashboard for the landing hero. Decorative: hidden from assistive technology. */
import { Banknote, CalendarDays, Clock, LayoutDashboard, MapPin, Target, Users } from "lucide-react";

const NAV = [
  { icon: LayoutDashboard, label: "Dashboard", on: true },
  { icon: Users, label: "Employees" },
  { icon: Clock, label: "Attendance" },
  { icon: CalendarDays, label: "Leave" },
  { icon: Banknote, label: "Payroll" },
  { icon: Target, label: "Performance" },
];
const BARS = [62, 78, 70, 88, 82, 94, 86];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function DashboardMock() {
  return (
    <div aria-hidden className="relative select-none">
      <div className="absolute -inset-x-6 -bottom-6 -top-10 -z-10 rounded-[2.5rem] bg-[radial-gradient(ellipse_at_top,rgba(51,165,119,0.22),transparent_65%)]" />
      <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-[0_30px_80px_-30px_rgba(10,51,39,0.45)]">
        <div className="flex items-center gap-1.5 border-b border-line bg-canvas px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-slate-300" /><span className="h-2.5 w-2.5 rounded-full bg-slate-300" /><span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
          <span className="ml-3 hidden h-5 flex-1 max-w-[220px] rounded-md bg-white text-[10px] leading-5 text-muted ring-1 ring-line sm:block"><span className="px-2">nexhr.app/dashboard</span></span>
        </div>
        <div className="flex">
          <div className="hidden w-40 shrink-0 bg-brand-900 p-3 sm:block">
            <div className="mb-4 flex items-center gap-2 px-1">
              <span className="grid h-6 w-6 place-items-center rounded-md bg-brand-500 text-[11px] font-bold text-white">N</span>
              <span className="text-xs font-semibold text-white">NexHR</span>
            </div>
            {NAV.map((n) => (
              <div key={n.label} className={`mb-0.5 flex items-center gap-2 rounded-md px-2 py-1.5 text-[11px] font-medium ${n.on ? "bg-white/15 text-white" : "text-brand-100/75"}`}>
                <n.icon className="h-3.5 w-3.5" />{n.label}
              </div>
            ))}
          </div>
          <div className="min-w-0 flex-1 bg-canvas p-3 sm:p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-semibold text-ink">Good morning</div>
                <div className="text-[10px] text-muted">Here is what is happening today</div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-md bg-brand-600 px-2 py-1 text-[10px] font-semibold text-white"><MapPin className="h-3 w-3" />Check in</span>
            </div>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {[
                { l: "Employees", v: "48", c: "bg-brand-50 text-brand-700" },
                { l: "Present today", v: "41", c: "bg-emerald-50 text-emerald-700" },
                { l: "On leave", v: "3", c: "bg-sky-50 text-sky-700" },
                { l: "Pending requests", v: "5", c: "bg-amber-50 text-amber-700" },
              ].map((s) => (
                <div key={s.l} className="rounded-lg border border-line bg-white p-2.5">
                  <div className="text-[10px] font-medium text-muted">{s.l}</div>
                  <div className="mt-1 flex items-center justify-between">
                    <span className="text-lg font-semibold leading-none text-ink tabular-nums">{s.v}</span>
                    <span className={`h-5 w-5 rounded-md ${s.c}`} />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-2 grid gap-2 lg:grid-cols-[1.4fr_1fr]">
              <div className="rounded-lg border border-line bg-white p-3">
                <div className="mb-2 text-[11px] font-semibold text-ink">Attendance this week</div>
                <div className="flex h-24 items-end gap-2">
                  {BARS.map((h, i) => (
                    <div key={i} className="flex h-full flex-1 flex-col items-center gap-1">
                      <div className="flex w-full flex-1 items-end"><div className="w-full rounded-t bg-gradient-to-t from-brand-600 to-brand-400" style={{ height: `${h}%` }} /></div>
                      <span className="text-[9px] text-muted">{DAYS[i]}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-lg border border-line bg-white p-3">
                <div className="mb-2 text-[11px] font-semibold text-ink">Payroll for this month</div>
                {[
                  { l: "Draft generated", done: true },
                  { l: "Tax, EOBI and PF applied", done: true },
                  { l: "Awaiting approval", done: false },
                ].map((r) => (
                  <div key={r.l} className="flex items-center gap-2 py-1 text-[10px] text-ink">
                    <span className={`h-2 w-2 rounded-full ${r.done ? "bg-brand-500" : "bg-amber-400"}`} />{r.l}
                  </div>
                ))}
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full w-2/3 rounded-full bg-brand-500" /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
