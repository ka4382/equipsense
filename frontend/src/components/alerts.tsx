"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, ScanSearch } from "lucide-react";
import { NewOrder } from "./orders";
import { ResultDialog } from "./observations";
import { Button } from "./ui/button";
import { Empty, Issue, Loading } from "./ui/states";
import { Badge, Export, FilterBar, Heading, Pager, Panel, Refresh } from "./workspace";
import type { Alert, Filters, Page, Prediction } from "@/lib/contracts";
import { timestamp } from "@/lib/format";
import { useRecord, useSession, useWrite } from "@/lib/session";

function AlertActions({ item }: { item: Alert }) {
  const [view, setView] = useState(false);
  const { canWrite } = useSession();
  const request = useWrite("Alert acknowledged.");
  const prediction = useRecord<Prediction>("/predictions/" + item.prediction_id, {}, { enabled: view && !!item.prediction_id });
  return <>
    <div className="actions">
      {item.prediction_id && <Button type="button" size="small" variant="outline" onClick={() => setView(true)}>
        View prediction #{item.prediction_id}
      </Button>}
      <Button size="small" variant="outline" asChild>
        <Link href={"/troubleshooting?equipment_id=" + item.equipment_id}><ScanSearch />Investigate</Link>
      </Button>
      {canWrite && !item.acknowledged && <>
        <Button type="button" variant="outline" size="small" disabled={request.isPending}
          onClick={() => request.mutate({ path: "/alerts/" + item.id, body: { acknowledged: true }, method: "PATCH" })}>
          <Check />Acknowledge
        </Button>
        <NewOrder equipment={item.equipment_id} prediction={item.prediction_id ?? undefined} />
      </>}
    </div>
    {request.error && <Issue error={request.error} />}
    {view && (prediction.error ? <Issue error={prediction.error} retry={prediction.refetch} /> :
      prediction.data ? <ResultDialog item={prediction.data} close={() => setView(false)} /> : <Loading />)}
  </>;
}

export function AlertList({ notifications = false }: { notifications?: boolean }) {
  const [filters, setFilters] = useState<Filters>({});
  const [state, setState] = useState(notifications ? "false" : "");
  const [offset, setOffset] = useState(0);
  const rows = useRecord<Page<Alert>>("/alerts", { ...filters, acknowledged: state, limit: 8, offset }, { refetchInterval: 15_000 });
  return <>
    <Heading title={notifications ? "Notifications" : "Alerts"}
      subtitle={notifications ? "Unacknowledged alerts across the workspace." : "Review risk alerts and their original predictions."}>
      <Refresh onClick={rows.refetch} busy={rows.isFetching} />
      {notifications ? <Button asChild><Link href="/alerts">All alerts</Link></Button> : <Export kind="alerts" filters={filters} label="Export alert history" />}
    </Heading>
    {!notifications && <FilterBar filters={filters} set={(next) => { setFilters(next); setOffset(0); }}>
      <label className="field">Acknowledgement
        <select className="control" value={state} onChange={(event) => { setState(event.target.value); setOffset(0); }}>
          <option value="">All alerts</option><option value="false">Unacknowledged</option><option value="true">Acknowledged</option>
        </select>
      </label>
    </FilterBar>}
    <Panel title={notifications ? "Needs attention" : "Alert history"}
      note={rows.data ? rows.data.total + " matching alerts · UTC" : undefined}>
      {rows.error ? <Issue error={rows.error} retry={rows.refetch} /> : !rows.data ? <Loading /> :
        !rows.data.total ? <Empty>{notifications ? "No pending notifications." : "No matching alerts."}</Empty> :
        <>
          <ul>{rows.data.items.map((item) => <li key={item.id} className="panel-footer stack">
            <div>
              <div className="actions">
                <Link href={"/equipment/" + item.equipment_id} className="mono text-link">{item.equipment_id}</Link>
                <Badge value={item.risk} />
                {item.acknowledged && <Badge value="Acknowledged" />}
                <span className="micro">{timestamp(item.created_at)} UTC</span>
              </div>
              <p className="mt-2">{item.message}</p>
            </div>
            <AlertActions item={item} />
          </li>)}</ul>
          <Pager offset={offset} total={rows.data.total} limit={8} onChange={setOffset} />
        </>}
    </Panel>
    {!notifications && state && <p className="micro">The CSV includes both acknowledgement states in the selected date and equipment range.</p>}
  </>;
}
