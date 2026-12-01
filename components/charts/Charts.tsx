"use client";
/** Recharts wrappers used by the dashboard and the reports. Data comes from the server as plain objects. */
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/** Brand greens first, then supporting tones for extra series. */
export const CHART_COLORS = ["#07845a", "#6cc39d", "#0a3327", "#a3dcc1", "#33a577", "#f59e0b", "#38bdf8", "#a78bfa", "#94a3b8"];

export interface ChartProps {
  type: "bar" | "stacked" | "line" | "donut";
  data: Record<string, string | number>[];
  xKey: string;
  series: { key: string; label: string; color?: string }[];
  height?: number;
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const axis = { fontSize: 11, fill: "#64756d" };
const tooltipStyle = { borderRadius: 8, border: "1px solid #e4eae7", fontSize: 12, boxShadow: "0 4px 12px rgb(16 40 30 / 0.08)" };
const fmtValue = (v: unknown) => (typeof v === "number" ? full.format(v) : String(v ?? ""));
const short = (v: unknown) => { const s = String(v ?? ""); return s.length > 14 ? `${s.slice(0, 13)}…` : s; };

export function Chart({ type, data, xKey, series, height = 260 }: ChartProps) {
  const hasData = data.some((d) => series.some((s) => Number(d[s.key]) > 0));
  if (!hasData) return <div className="grid place-items-center text-sm text-muted" style={{ height }}>No data to chart yet</div>;
  const color = (i: number) => series[i]?.color ?? CHART_COLORS[i % CHART_COLORS.length];

  if (type === "donut") {
    const key = series[0].key;
    const rows = data.filter((d) => Number(d[key]) > 0);
    return (
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie data={rows} dataKey={key} nameKey={xKey} innerRadius="55%" outerRadius="85%" paddingAngle={2} stroke="#fff" strokeWidth={2}>
            {rows.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
          </Pie>
          <Tooltip formatter={fmtValue} contentStyle={tooltipStyle} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
        </PieChart>
      </ResponsiveContainer>
    );
  }
  if (type === "line") {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e4eae7" vertical={false} />
          <XAxis dataKey={xKey} tick={axis} tickLine={false} axisLine={{ stroke: "#e4eae7" }} />
          <YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => compact.format(v)} />
          <Tooltip formatter={fmtValue} contentStyle={tooltipStyle} />
          {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s, i) => <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={color(i)} strokeWidth={2} fill={color(i)} fillOpacity={0.12} />)}
        </AreaChart>
      </ResponsiveContainer>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid strokeDasharray="3 3" stroke="#e4eae7" vertical={false} />
        <XAxis dataKey={xKey} tick={axis} tickLine={false} axisLine={{ stroke: "#e4eae7" }} tickFormatter={short} interval="preserveStartEnd" />
        <YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => compact.format(v)} />
        <Tooltip formatter={fmtValue} contentStyle={tooltipStyle} cursor={{ fill: "#f5f8f6" }} />
        {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} fill={color(i)} stackId={type === "stacked" ? "a" : undefined} maxBarSize={44}
            radius={type === "stacked" ? (i === series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]) : [4, 4, 0, 0]} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
