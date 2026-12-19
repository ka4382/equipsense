"use client";

import { useState } from "react";
import { Columns3, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterBar, Heading } from "@/components/workspace";
import { NewOrder, OrderHistory, ServiceTabs } from "@/components/orders";
import { priorities, statuses, type Filters } from "@/lib/contracts";

export default function WorkOrders() {
  const [filters, set] = useState<Filters & { priority?: string }>({});
  const [board, setBoard] = useState(false);

  return <>
    <Heading title="Work orders" subtitle="Track assignments, deadlines and completed work.">
      <Button type="button" variant="outline" onClick={() => setBoard(!board)}>
        {board ? <><List />Table view</> : <><Columns3 />Kanban view</>}
      </Button>
      <NewOrder />
    </Heading>
    <ServiceTabs active="/work-orders" />
    <FilterBar filters={filters} set={set}>
      <label className="field">Status
        <select className="control" value={filters.status || ""} onChange={(event) => set({ ...filters, status: event.target.value })}>
          <option value="">All statuses</option>{statuses.map((value) => <option key={value}>{value}</option>)}
        </select>
      </label>
      <label className="field">Priority
        <select className="control" value={filters.priority || ""} onChange={(event) => set({ ...filters, priority: event.target.value })}>
          <option value="">All priorities</option>{priorities.map((value) => <option key={value}>{value}</option>)}
        </select>
      </label>
    </FilterBar>
    <OrderHistory key={JSON.stringify([filters, board])} filters={filters} board={board} />
  </>;
}
