"use client";

import { useState } from "react";
import { Empty, Issue, Loading } from "@/components/ui/states";
import { Heading, Pager, Panel, Refresh, Table } from "@/components/workspace";
import type { Audit, Page } from "@/lib/contracts";
import { timestamp } from "@/lib/format";
import { useRecord } from "@/lib/session";

export default function AuditLogs() {
  const [offset, setOffset] = useState(0);
  const logs = useRecord<Page<Audit>>("/admin/audit-logs", { limit: 20, offset });
  return <>
    <Heading title="Audit logs" subtitle="Account and operational events in reverse chronological order.">
      <Refresh busy={logs.isFetching} onClick={logs.refetch} />
    </Heading>
    <Panel title="Recorded events">
      {logs.error ? <Issue error={logs.error} retry={logs.refetch} /> : !logs.data ? <Loading /> :
        !logs.data.total ? <Empty>No audit events.</Empty> : <>
          <Table label="Audit records" columns={["Event", "Created (UTC)", "Username", "Action", "Detail"]}>
            {logs.data.items.map((item) => <tr key={item.id}>
              <td className="mono">#{item.id}</td><td>{timestamp(item.created_at)}</td><td>{item.username}</td>
              <td>{item.action}</td><td className="wrap-cell">{item.detail || "—"}</td>
            </tr>)}
          </Table>
          <Pager offset={offset} limit={20} total={logs.data.total} onChange={setOffset} />
        </>}
    </Panel>
  </>;
}
