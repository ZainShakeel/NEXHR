import { Clock, MapPin } from "lucide-react";
import { getSession } from "@/lib/session";
import { fmtDate, fmtMinutes, fmtTime } from "@/lib/dates";
import { Badge, Card, StatusBadge } from "@/components/ui";
import { getPunchState } from "@/lib/attendance/engine";
import { LiveClock, LiveDuration, PunchButton } from "./PunchClient";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="mt-0.5 truncate text-[15px] font-semibold text-ink tabular-nums">{children}</div>
    </div>
  );
}

/** Today's check-in / check-out card for the signed-in employee (used on the dashboard and attendance page). */
export async function PunchCard() {
  const s = await getSession();
  if (!s?.employeeId) return null;
  const state = await getPunchState(s);
  if (!state) return null;
  const tz = s.company.timezone;
  const { row, shift, phase, day, isOffDay, employee, policy } = state;
  const now = new Date();
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now);
  const elapsed = row?.checkIn ? Math.max(0, Math.floor((now.getTime() - row.checkIn.getTime()) / 60_000)) : 0;
  const fenced = policy.geofenceRequired && employee.hasGeofence && (employee.workMode === "ONSITE" || !policy.allowRemoteCheckIn);

  return (
    <Card className="@container overflow-hidden">
      <div className="flex flex-col gap-5 p-5 @4xl:flex-row @4xl:items-center @4xl:justify-between">
        <div className="flex items-center gap-4">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Clock className="h-6 w-6" /></div>
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-muted">{fmtDate(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</div>
            <div className="text-2xl font-semibold tracking-tight text-ink"><LiveClock tz={tz} initial={clock} /></div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
              <span>{shift.name} shift · {shift.startTime} – {shift.endTime}</span>
              {isOffDay && <Badge tone="purple">Day off</Badge>}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-8 gap-y-3 @lg:grid-cols-4 @4xl:flex-1 @4xl:px-6">
          <Fact label="Check in">{row?.checkIn ? fmtTime(row.checkIn, tz) : "—"}</Fact>
          <Fact label="Check out">{row?.checkOut ? fmtTime(row.checkOut, tz) : "—"}</Fact>
          <Fact label={phase === "DONE" ? "Worked" : "Time so far"}>
            {phase === "DONE" ? fmtMinutes(row!.workedMinutes) : phase === "OUT" ? <LiveDuration since={row!.checkIn!.toISOString()} initialMinutes={elapsed} /> : "—"}
          </Fact>
          <div>
            <div className="text-xs font-medium text-muted">Status</div>
            <div className="mt-1">{row ? <StatusBadge status={row.status} /> : <Badge>{isOffDay ? "Day off" : "Not checked in"}</Badge>}</div>
          </div>
        </div>

        <div className="shrink-0">
          {phase === "DONE"
            ? <div className="rounded-lg bg-emerald-50 px-4 py-2.5 text-center text-[13px] font-medium text-emerald-700">Day complete</div>
            : <PunchButton phase={phase} hybrid={employee.workMode === "HYBRID"} />}
        </div>
      </div>

      {(row?.checkIn || fenced) && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line bg-canvas/50 px-5 py-2.5 text-[13px] text-muted">
          {row?.checkIn && row.lateMinutes > 0 && <span>Late by <b className="font-medium text-amber-700">{fmtMinutes(row.lateMinutes)}</b></span>}
          {phase === "DONE" && row!.earlyLeaveMinutes > 0 && <span>Left early by <b className="font-medium text-amber-700">{fmtMinutes(row!.earlyLeaveMinutes)}</b></span>}
          {phase === "DONE" && row!.overtimeMinutes > 0 && <span>Overtime <b className="font-medium text-ink">{fmtMinutes(row!.overtimeMinutes)}</b>{row!.overtimeApproved ? " (approved)" : " (pending approval)"}</span>}
          {row?.checkIn && <span>{row.workMode === "REMOTE" ? "Working remotely" : "On-site"}</span>}
          {row?.checkIn && row.inGeofence != null && (
            <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{row.inGeofence ? "Inside office location" : "Outside office location"}</span>
          )}
          {!row?.checkIn && fenced && (
            <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />Check-in requires your location{employee.branchName ? ` at ${employee.branchName}` : ""}.</span>
          )}
          {phase === "OUT" && <span>Remember to check out before you leave.</span>}
        </div>
      )}
    </Card>
  );
}
