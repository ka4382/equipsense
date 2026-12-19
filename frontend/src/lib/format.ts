const utc = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const dateOnly = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC", day: "2-digit", month: "short", year: "numeric",
});
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

export const date = (input?: string | null) => input ? dateOnly.format(new Date(input)) : "—";
export const timestamp = (input?: string | null) => input ? utc.format(new Date(input)) : "—";
export const time = (input?: string | null) => input ? clock.format(new Date(input)) : "—";
export const today = () => new Date().toISOString().slice(0, 10);
export const score = (input?: number | null) => input == null ? "—" : input.toFixed(4);

export function riskCounts(data: { total: number; normal: number; review: number; elevated: number }) {
  const unclassified = Math.max(0, data.total - data.normal - data.review - data.elevated);
  return [
    { name: "Normal", value: data.normal, fill: "var(--teal)" },
    { name: "Review", value: data.review, fill: "#e59a28" },
    { name: "Elevated", value: data.elevated, fill: "#d55451" },
    { name: "Unrated", value: unclassified, fill: "#92a2bb" },
  ];
}

export const measures = {
  air_temp: { label: "Air temperature", unit: "K", min: 250, max: 350 },
  process_temp: { label: "Process temperature", unit: "K", min: 250, max: 400 },
  rpm: { label: "Rotational speed", unit: "rpm", min: 1, max: 5000 },
  torque: { label: "Torque", unit: "Nm", min: 0, max: 150 },
  tool_wear: { label: "Tool wear", unit: "min", min: 0, max: 500 },
};

export const measureNames = Object.keys(measures) as (keyof typeof measures)[];
