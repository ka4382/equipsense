import type { Prediction, Sensors } from "./contracts";
import { measureNames } from "./format";

export type TrendPoint = { time: number; value: number; count: number };

// The fleet line averages samples within each UTC hour. Connecting raw points
// across different assets would imply the samples came from a single machine.
export function trendPoints(rows: Prediction[], metric: keyof Sensors, individual: boolean): TrendPoint[] {
  if (individual) return rows.map((row) => ({
    time: Date.parse(row.recorded_at), value: row[metric], count: 1,
  }));
  const hours = new Map<number, { sum: number; count: number }>();
  for (const row of rows) {
    const time = Math.floor(Date.parse(row.recorded_at) / 3_600_000) * 3_600_000;
    const bucket = hours.get(time) ?? { sum: 0, count: 0 };
    bucket.sum += row[metric];
    bucket.count++;
    hours.set(time, bucket);
  }
  return Array.from(hours, ([time, { sum, count }]) => ({ time, value: Number((sum / count).toFixed(2)), count }));
}

export function trendsCSV(rows: Prediction[]) {
  // Only include these typed fields. No free-text notes or descriptions.
  const fields = ["equipment_id", "recorded_at", "source", "product_type", ...measureNames, "risk", "score"] as const;
  function cell(value: number | string) {
    if (typeof value === "number") return String(value);
    const safe = /^[\s\uFEFF]*[=+@\-＝＋－＠]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  return "\uFEFF" + [fields.join(","), ...rows.map((row) => fields.map((key) => cell(row[key])).join(","))].join("\r\n");
}
