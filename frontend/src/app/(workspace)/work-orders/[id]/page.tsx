"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Issue, Loading } from "@/components/ui/states";
import { Badge, Heading, Panel } from "@/components/workspace";
import { Due } from "@/components/orders";
import type { Detail, OrderStatus } from "@/lib/contracts";
import { timestamp } from "@/lib/format";
import { useRecord, useSession, useWrite } from "@/lib/session";

const transitions: Partial<Record<OrderStatus, [OrderStatus, string]>> = {
  Open: ["Scheduled", "Schedule"], Scheduled: ["In Progress", "Start work"], "In Progress": ["Completed", "Complete"],
};

export default function OrderDetails() {
  const { canWrite } = useSession();
  const { id } = useParams<{ id: string }>();
  const [target, setTarget] = useState<OrderStatus>();
  const path = "/maintenance/" + encodeURIComponent(id);
  const order = useRecord<Detail>(path, {}, { refetchInterval: 15_000 });
  const move = useWrite<Detail>("Work order updated.", () => setTarget(undefined));
  if (order.error) return <Issue error={order.error} retry={order.refetch} />;
  if (!order.data) return <Loading label="Loading work order" />;
  const item = order.data;
  const next = transitions[item.status];
  function choose(status: OrderStatus) {
    move.reset();
    setTarget(status);
  }
  function update(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get("reason");
    move.mutate({ path, method: "PATCH", body: { status: target, reason } });
  }
  return <>
    <Heading title={"Work order WO-" + item.id} back={["Work orders", "/work-orders"]}
      subtitle={<span className="actions"><Badge value={item.status} /><Badge value={item.priority} /></span>}>
      {canWrite && next && <>
        <Button type="button" variant="outline" onClick={() => choose("Cancelled")}>Cancel order</Button>
        <Button type="button" onClick={() => choose(next[0])}>{next[1]} <ArrowRight /></Button>
      </>}
    </Heading>
    <div className="primary-grid">
      <Panel title={item.category + " details"}>
        <div className="panel-body stack">
          <p className="text-lg font-medium">{item.description}</p>
          <dl className="details">
            <div><dt>Equipment</dt><dd><Link className="text-link mono" href={"/equipment/" + item.equipment_id}>{item.equipment_id}</Link></dd></div>
            <div><dt>Assigned technician</dt><dd>{item.technician}</dd></div>
            <div><dt>Due date</dt><dd><Due item={item} /></dd></div>
            <div><dt>Created (UTC)</dt><dd>{timestamp(item.created_at)}</dd></div>
            {item.completed_at && <div><dt>Completed (UTC)</dt><dd>{timestamp(item.completed_at)}</dd></div>}
            {item.prediction_id && <div><dt>Prediction</dt><dd>#{item.prediction_id}</dd></div>}
            {item.suggestion_id && <div><dt>Suggestion</dt><dd>#{item.suggestion_id}</dd></div>}
          </dl>
          {item.notes && <div><h3>Notes</h3><p className="subtle whitespace-pre-wrap mt-1">{item.notes}</p></div>}
          {item.cancel_reason && <div><h3>Cancellation reason</h3><p>{item.cancel_reason}</p></div>}
        </div>
      </Panel>
      <Panel title="Status history">
        <ol className="timeline panel-body">{item.events.map((event, i) => <li key={i}>
          <Badge value={event.status} />
          <p className="micro mt-1">{timestamp(event.created_at)} UTC</p>
          {event.notes && <p className="mt-2">{event.notes}</p>}
        </li>)}</ol>
      </Panel>
    </div>
    <Modal title={target === "Cancelled" ? "Cancel this order?" : "Change work-order status?"}
      description={"WO-" + id + " will move from " + item.status + " to " + target + "."}
      open={!!target} close={() => { if (!move.isPending) setTarget(undefined); }}>
      <form onSubmit={update} className="stack">
        <label className="field">{target === "Cancelled" ? "Cancellation reason" : "Event notes (optional)"}
          <textarea className="control" name="reason" required={target === "Cancelled"} rows={3} maxLength={500} />
        </label>
        {move.error && <Issue error={move.error} />}
        <div className="actions justify-end">
          <Button type="button" variant="outline" onClick={() => setTarget(undefined)}>Back</Button>
          <Button type="submit" disabled={move.isPending} variant={target === "Cancelled" ? "danger" : "primary"}>
            {move.isPending ? "Saving…" : "Confirm"}
          </Button>
        </div>
      </form>
    </Modal>
  </>;
}
