"use client";

import type { ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatCompactINR, formatINR } from "@/lib/money";

const NAVY = "#283456";
const EMERALD = "#059669";
const AMBER = "#f59e0b";
const RED = "#dc2626";
const SLATE = "#94a3b8";
const GRID = "#eef1f5";

const AXIS_TICK = { fontSize: 11, fill: "#64748b" } as const;
const CATEGORY_TICK = { fontSize: 10.5, fill: "#64748b" } as const;

/** Keeps angled category labels from colliding on narrow screens; full names remain in the tooltip. */
function shortTick(value: string | number) {
  const text = String(value);
  return text.length > 10 ? `${text.slice(0, 9)}…` : text;
}

const TOOLTIP_STYLE = {
  borderRadius: 10,
  border: "1px solid #e2e8f0",
  fontSize: 12,
  boxShadow: "0 10px 28px -12px rgba(15,23,42,0.22)",
} as const;

const currency = (value: number | string) => formatINR(Number(value));

/** Clips Recharts' hidden tooltip layer, which is absolutely positioned and can otherwise widen the page. */
function ChartFrame({ children }: { children: ReactNode }) {
  return <div className="min-w-0 overflow-hidden">{children}</div>;
}

export type CategoryChartDatum = {
  name: string;
  allocated: number;
  approved: number;
  pending: number;
  remaining: number;
};

export function CategorySpendChart({ data, height = 280 }: { data: CategoryChartDatum[]; height?: number }) {
  return (
    <ChartFrame>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
          <XAxis dataKey="name" tick={CATEGORY_TICK} tickLine={false} axisLine={false} interval={0} height={56} angle={-32} textAnchor="end" tickFormatter={shortTick} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={62} tickFormatter={(value) => formatCompactINR(Number(value))} />
          <Tooltip
            formatter={(value, name) => [currency(value as number), String(name)]}
            contentStyle={TOOLTIP_STYLE}
            cursor={{ fill: "rgba(40,52,86,0.05)" }}
          />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} iconType="circle" iconSize={8} />
          <Bar dataKey="approved" name="Approved spend" stackId="spend" fill={NAVY} radius={[0, 0, 0, 0]} maxBarSize={42} />
          <Bar dataKey="pending" name="Pending / flagged" stackId="spend" fill={AMBER} maxBarSize={42} />
          <Bar dataKey="remaining" name="Allocation left" stackId="spend" fill="#a7f3d0" maxBarSize={42} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export type CashflowChartDatum = { label: string; contributions: number; expenses: number; balance: number };

export function CashflowChart({ data, height = 280 }: { data: CashflowChartDatum[]; height?: number }) {
  return (
    <ChartFrame>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="contribFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={EMERALD} stopOpacity={0.26} />
              <stop offset="95%" stopColor={EMERALD} stopOpacity={0} />
            </linearGradient>
            <linearGradient id="expenseFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={NAVY} stopOpacity={0.22} />
              <stop offset="95%" stopColor={NAVY} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={62} tickFormatter={(value) => formatCompactINR(Number(value))} />
          <Tooltip formatter={(value, name) => [currency(value as number), String(name)]} contentStyle={TOOLTIP_STYLE} />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} iconType="circle" iconSize={8} />
          <Area type="monotone" dataKey="contributions" name="Contributions in" stroke={EMERALD} strokeWidth={2} fill="url(#contribFill)" />
          <Area type="monotone" dataKey="expenses" name="Approved spend" stroke={NAVY} strokeWidth={2} fill="url(#expenseFill)" />
        </AreaChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export type ForecastChartDatum = {
  name: string;
  approved: number;
  pending: number;
  predicted: number;
  allocated: number;
};

export function ForecastChart({ data, height = 300 }: { data: ForecastChartDatum[]; height?: number }) {
  return (
    <ChartFrame>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
          <XAxis dataKey="name" tick={CATEGORY_TICK} tickLine={false} axisLine={false} interval={0} height={56} angle={-32} textAnchor="end" tickFormatter={shortTick} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={62} tickFormatter={(value) => formatCompactINR(Number(value))} />
          <Tooltip formatter={(value, name) => [currency(value as number), String(name)]} contentStyle={TOOLTIP_STYLE} />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} iconType="circle" iconSize={8} />
          <Bar dataKey="approved" name="Approved" stackId="actual" fill={NAVY} maxBarSize={38} />
          <Bar dataKey="pending" name="Expected pending" stackId="actual" fill={AMBER} maxBarSize={38} />
          <Line type="monotone" dataKey="predicted" name="Predicted final" stroke={RED} strokeWidth={2.5} dot={{ r: 3 }} />
          <Line type="monotone" dataKey="allocated" name="Allocation" stroke={SLATE} strokeDasharray="5 4" strokeWidth={1.5} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export function UtilizationDonut({
  approved,
  pending,
  remaining,
  height = 220,
}: {
  approved: number;
  pending: number;
  remaining: number;
  height?: number;
}) {
  const rows = [
    { name: "Approved spend", value: Math.max(0, approved), color: NAVY },
    { name: "Pending commitments", value: Math.max(0, pending), color: AMBER },
    { name: "Available budget", value: Math.max(0, remaining), color: EMERALD },
  ];
  const data = rows.filter((item) => item.value > 0);
  const total = data.reduce((sum, item) => sum + item.value, 0);

  if (total === 0) {
    return <div className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">No budget data yet.</div>;
  }

  return (
    <div className="relative">
      <ChartFrame>
        <ResponsiveContainer width="100%" height={height}>
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="92%" paddingAngle={2} stroke="none">
              {data.map((entry) => (
                <Cell key={entry.name} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip formatter={(value, name) => [currency(value as number), String(name)]} contentStyle={TOOLTIP_STYLE} />
          </PieChart>
        </ResponsiveContainer>
      </ChartFrame>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">Utilised</span>
        <span className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums text-slate-900">
          {total > 0 ? `${Math.round((approved / total) * 100)}%` : "0%"}
        </span>
      </div>
    </div>
  );
}

export function BudgetTrendChart({
  data,
  budget,
  height = 260,
}: {
  data: Array<{ label: string; spend: number }>;
  budget: number;
  height?: number;
}) {
  return (
    <ChartFrame>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={20} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={62} tickFormatter={(value) => formatCompactINR(Number(value))} />
          <Tooltip formatter={(value) => [currency(value as number), "Cumulative spend"]} contentStyle={TOOLTIP_STYLE} />
          <ReferenceLine
            y={budget}
            stroke={RED}
            strokeDasharray="5 4"
            label={{ value: "Budget", position: "insideTopRight", fill: RED, fontSize: 11 }}
          />
          <Bar dataKey="spend" name="Cumulative spend" fill={NAVY} radius={[4, 4, 0, 0]} maxBarSize={34} />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
