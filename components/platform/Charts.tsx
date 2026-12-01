"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const GREEN = "#07845a";
const PALETTE = ["#07845a", "#33a577", "#0ea5e9", "#f59e0b", "#7c3aed", "#db2777", "#64748b"];
const axis = { fontSize: 11, fill: "#64756d" };
const tooltipStyle = { borderRadius: 10, border: "1px solid #e4eae7", fontSize: 12, boxShadow: "0 4px 14px rgb(16 40 30 / 0.08)" };
const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const full = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);

/** New workspaces per month. */
export function SignupsChart({ data }: { data: { label: string; count: number }[] }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Bar chart of company sign-ups per month over the last 12 months">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e4eae7" vertical={false} />
          <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip cursor={{ fill: "#ecf8f2" }} contentStyle={tooltipStyle} formatter={(v) => [full(Number(v)), "Sign-ups"]} />
          <Bar isAnimationActive={false} dataKey="count" fill={GREEN} radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Subscription payments by the month their period starts. */
export function RevenueChart({ data, currency }: { data: { label: string; amount: number }[]; currency: string }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Area chart of subscription revenue per month over the last 12 months">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="platformRevenue" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={GREEN} stopOpacity={0.28} />
              <stop offset="100%" stopColor={GREEN} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e4eae7" vertical={false} />
          <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={(v) => compact(Number(v))} width={44} />
          <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${currency} ${full(Number(v))}`, "Revenue"]} />
          <Area isAnimationActive={false} type="monotone" dataKey="amount" stroke={GREEN} strokeWidth={2} fill="url(#platformRevenue)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Donut of companies per plan with an HTML legend. */
export function PlanChart({ data }: { data: { name: string; count: number }[] }) {
  const total = data.reduce((a, d) => a + d.count, 0);
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="h-48 w-48 shrink-0" role="img" aria-label="Donut chart of companies by plan">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie isAnimationActive={false} data={data} dataKey="count" nameKey="name" innerRadius={52} outerRadius={80} paddingAngle={2} stroke="none">
              {data.map((d, i) => <Cell key={d.name} fill={PALETTE[i % PALETTE.length]} />)}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => [full(Number(v)), String(n)]} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="w-full min-w-0 max-w-xs space-y-2 text-sm">
        {data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
            <span className="min-w-0 flex-1 truncate text-ink">{d.name}</span>
            <span className="tabular-nums font-medium text-ink">{d.count}</span>
            <span className="w-10 text-right text-xs tabular-nums text-muted">{total ? Math.round((d.count / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
