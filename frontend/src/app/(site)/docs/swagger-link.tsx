"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { get } from "@/lib/api";

export function SwaggerLink() {
  const config = useQuery({ queryKey: ["config"], queryFn: () => get<{docs: string}>("/config") });
  if (config.error) return <button type="button" onClick={() => config.refetch()}>Retry API link</button>;
  if (!config.data) return <span role="status">Loading API link…</span>;
  return <a href={config.data.docs}>Swagger API <ArrowUpRight /></a>;
}
