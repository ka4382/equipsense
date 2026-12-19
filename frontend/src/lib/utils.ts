import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...values: ClassValue[]) {
  return twMerge(clsx(values));
}

export const repository = "https://github.com/ka4382/equipsense";
export const dataset = "https://archive.ics.uci.edu/dataset/601/ai4i+2020+predictive+maintenance+dataset";

export function safeDestination(input?: string | null) {
  if (!input?.startsWith("/") || input.startsWith("//") || /[\\\r\n\t]/.test(input)) return "/dashboard";
  const parsed = new URL(input, "http://localhost");
  return parsed.origin === "http://localhost" && !parsed.pathname.startsWith("//")
    ? parsed.pathname + parsed.search
    : "/dashboard";
}
