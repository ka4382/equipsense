"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Export, FilterBar, Heading } from "@/components/workspace";
import { Observations } from "@/components/observations";
import type { Filters } from "@/lib/contracts";

export default function PredictionHistory() {
  const params = useSearchParams();
  const [filters, setFilters] = useState<Filters>({ equipment_id: params.get("equipment_id") ?? "" });
  return <>
    <Heading title="Prediction history" back={["Predictions", "/predictions"]} subtitle="Filter by the original reading time in UTC.">
      <Export kind="predictions" filters={filters} />
    </Heading>
    <FilterBar filters={filters} set={setFilters} />
    <Observations key={JSON.stringify(filters)} filters={filters} />
  </>;
}
