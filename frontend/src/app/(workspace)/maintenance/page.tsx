"use client";

import { useState } from "react";
import Link from "next/link";
import { NewOrder, Due, ServiceTabs, activeOrder } from "@/components/orders";
import { Empty, Issue, Loading } from "@/components/ui/states";
import { Badge, Heading, Pager, Panel, Refresh, Table } from "@/components/workspace";
import type { Equipment, Page, Suggestion, WorkOrder } from "@/lib/contracts";
import { date } from "@/lib/format";
import { useRecord, useSession } from "@/lib/session";

function Suggestions() {
  const [offset, setOffset] = useState(0);
  const { canWrite } = useSession();
  const list = useRecord<Page<Suggestion>>("/suggestions", { offset, limit: 6 }, { refetchInterval: 20_000 });
  return <Panel title="Suggestions for review" note="Inspection reminders, diagnostic suggestions and elevated scores require human approval."
    actions={<Refresh busy={list.isFetching} onClick={list.refetch} />}>
    {list.error ? <Issue error={list.error} retry={list.refetch} /> : !list.data ? <Loading /> :
      !list.data.total ? <Empty>No pending suggestions.</Empty> : <>
        <Table label="Suggestions" columns={["Equipment", "Category", "Suggested work", "Due date", ...(canWrite ? ["Approval"] : [])]}>
          {list.data.items.map((row) => <tr key={row.id}>
            <td><Link className="mono text-link" href={"/equipment/" + row.equipment_id}>{row.equipment_id}</Link></td>
            <td>{row.category}</td><td className="wrap-cell">{row.description}
              {row.prediction_id && <p className="micro">Prediction #{row.prediction_id}</p>}
            </td>
            <td>{date(row.due_date)}</td>{canWrite && <td><NewOrder suggestion={row} /></td>}
          </tr>)}
        </Table>
        <Pager offset={offset} limit={6} total={list.data.total} onChange={setOffset} />
      </>}
  </Panel>;
}

function Schedule() {
  const [offset, setOffset] = useState(0);
  const records = useRecord<Page<Equipment>>("/equipment", { status: "active", limit: 8, offset });
  return <Panel title="Preventive schedule" note="The next due date comes from the service interval and maintenance history.">
    {records.error ? <Issue error={records.error} retry={records.refetch} /> : !records.data ? <Loading /> :
      !records.data.total ? <Empty>No active equipment.</Empty> : <>
        <Table label="Preventive schedule" columns={["Equipment", "Interval", "Next due"]}>
          {records.data.items.map((item) => <tr key={item.id}>
            <td><Link className="text-link mono" href={"/equipment/" + item.id}>{item.id}</Link></td>
            <td>{item.interval_days} days</td><td>{date(item.next_due)}</td>
          </tr>)}
        </Table>
        <Pager offset={offset} limit={8} total={records.data.total} onChange={setOffset} />
      </>}
  </Panel>;
}

function Agenda() {
  const [offset, setOffset] = useState(0);
  const records = useRecord<Page<WorkOrder>>("/maintenance", { limit: 500, offset }, { refetchInterval: 20_000 });
  const active = records.data?.items.filter(activeOrder).sort((a, b) => a.due_date.localeCompare(b.due_date)) ?? [];
  return <Panel title="Upcoming and overdue" note="Outstanding work in due-date order.">
    {records.error ? <Issue error={records.error} retry={records.refetch} /> : !records.data ? <Loading /> : <>
      {!active.length ? <Empty>No outstanding work in this group.</Empty> :
        <ul className="agenda">{active.map((item) => <li key={item.id}>
          <Link href={"/work-orders/" + item.id}>
            <div className="actions spread">
              <span className="text-link mono">WO-{item.id} · {item.equipment_id}</span>
              <Badge value={item.priority} />
            </div>
            <p>{item.description}</p>
            <div className="subtle"><Due item={item} /></div>
          </Link>
        </li>)}</ul>}
      {records.data.total > 500 && <Pager offset={offset} limit={500} total={records.data.total} onChange={setOffset} />}
    </>}
  </Panel>;
}

export default function Maintenance() {
  return <>
    <Heading title="Maintenance" subtitle="Review recommended work before committing to a date and an assignment.">
      <NewOrder />
    </Heading>
    <ServiceTabs active="/maintenance" />
    <Suggestions />
    <div className="split-grid"><Agenda /><Schedule /></div>
  </>;
}
