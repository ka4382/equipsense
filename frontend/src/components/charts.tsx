"use client";

import { useMemo } from "react";
import {
  Area, AreaChart, CartesianGrid, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { Prediction, Sensors, Summary } from "@/lib/contracts";
import { measures, riskCounts, timestamp } from "@/lib/format";
import { trendPoints } from "@/lib/trends";
import { Empty } from "./ui/states";

const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "2-digit", month: "short" });
const tick = { fill: "var(--muted)", fontSize: 11 };
const tooltip = {
  backgroundColor: "var(--paper)", border: "1px solid var(--line)", borderRadius: 7, color: "var(--ink)",
  boxShadow: "0 3px 10px #0B162810", fontSize: 13,
};

export function SensorChart({ rows, metric, individual }: {
  rows: Prediction[]; metric: keyof Sensors; individual: boolean;
}) {
  const points = useMemo(() => trendPoints(rows, metric, individual), [rows, metric, individual]);
  if (!rows.length) return <Empty>No readings for these filters.</Empty>;
  const detailedTicks = points.at(-1)!.time - points[0].time < 86_400_000;
  const { label, unit } = measures[metric];
  return <div className="sensor-chart" role="group" aria-label={label + " trend in " + unit}>
    <div className="chart-caption">
      <span>{label} ({unit})</span>
      <span>{individual ? "Each reading" : "Hourly mean"} · UTC</span>
    </div>
    <div className="plot-frame">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={60}>
        <AreaChart data={points} margin={{ top: 12, right: 20, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="sensor-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart)" stopOpacity={.21} />
              <stop offset="100%" stopColor="var(--chart)" stopOpacity={.01} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 4" />
          <XAxis type="number" dataKey="time" domain={["dataMin", "dataMax"]} tick={tick} axisLine={false}
            minTickGap={24} tickLine={false} tickMargin={8} tickFormatter={(value) => (detailedTicks ? hour : day).format(value)} />
          <YAxis domain={["auto", "auto"]} tick={tick} axisLine={false} tickLine={false} tickMargin={9} width={51} />
          <Tooltip contentStyle={tooltip} itemStyle={{ color: "var(--blue)" }} isAnimationActive={false}
            labelFormatter={(value) => timestamp(new Date(Number(value)).toISOString()) + " UTC"} />
          <Area type="linear" dataKey="value" name={label} unit={" " + unit} stroke="var(--chart)" strokeWidth={2.2}
            fill="url(#sensor-fill)" dot={points.length < 15} activeDot={{ r: 4 }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  </div>;
}

export function RiskChart({ summary }: { summary: Summary }) {
  const counts = riskCounts(summary);
  if (!summary.total) return <Empty>No equipment in scope.</Empty>;
  return <div className="risk-plot">
    <div className="donut">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <PieChart>
          <Pie data={counts.filter((entry) => entry.value)} dataKey="value" nameKey="name" cx="50%" cy="50%"
            innerRadius="70%" outerRadius="96%" paddingAngle={2} startAngle={90} endAngle={-270}
            stroke="none" isAnimationActive={false} />
          <Tooltip contentStyle={tooltip} itemStyle={{ color: "var(--ink)" }} isAnimationActive={false} />
        </PieChart>
      </ResponsiveContainer>
      <div className="donut-label" aria-hidden><strong>{summary.total}</strong><span>Assets</span></div>
    </div>
    <ul className="risk-legend">{counts.map((entry) => <li key={entry.name}>
      <span style={{ backgroundColor: entry.fill }} />{entry.name}<strong>{entry.value}</strong>
    </li>)}</ul>
  </div>;
}
