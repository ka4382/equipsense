"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "./ui/button";
import { Modal } from "./ui/dialog";
import { Empty, Issue, Loading } from "./ui/states";
import { Badge, EquipmentPicker, Pager, Panel, Table, Tabs } from "./workspace";
import { categories, priorities, statuses } from "@/lib/contracts";
import type { Filters, Page, Suggestion, WorkOrder } from "@/lib/contracts";
import { date, today } from "@/lib/format";
import { useRecord, useSession, useWrite } from "@/lib/session";
import "./orders.css";

export function ServiceTabs({ active }: { active: string }) {
  return <Tabs active={active} links={[
    ["Maintenance plan", "/maintenance"], ["Calendar", "/maintenance/calendar"], ["Work orders", "/work-orders"],
  ]} />;
}

export function NewOrder({ suggestion, due, equipment, prediction }: {
  suggestion?: Suggestion; due?: string; equipment?: string; prediction?: number;
}) {
  const { canWrite } = useSession();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(equipment || "");
  const router = useRouter();
  const create = useWrite<WorkOrder>("Work order created.", (result) => {
    setOpen(false);
    router.push("/work-orders/" + result.id);
  });
  if (!canWrite) return null;
  const asset = suggestion?.equipment_id || code;
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      ...Object.fromEntries(form), equipment_id: asset, category: suggestion?.category ?? form.get("category"),
      prediction_id: suggestion?.prediction_id ?? prediction, suggestion_id: suggestion?.id,
    };
    create.mutate({ path: "/maintenance", body });
  }

  return <>
    <Button type="button" size={suggestion ? "small" : "normal"} variant={suggestion ? "outline" : "primary"}
      onClick={() => { create.reset(); setCode(equipment || ""); setOpen(true); }}>
      {suggestion ? "Review" : <><Plus />New work order</>}
    </Button>
    <Modal title={suggestion ? "Review suggestion" : "New work order"} wide open={open}
      description={suggestion ? "Confirm the work, priority and technician before approval." : "The work order opens after you submit this form."}
      close={() => { if (!create.isPending) setOpen(false); }}>
      <form className="stack" onSubmit={submit}>
        <div className="fields">
          <div className="field full"><span>Equipment</span>
            <EquipmentPicker required value={asset} onChange={setCode} disabled={!!suggestion || !!prediction} />
          </div>
          <label className="field">Category
            <select name="category" className="control" defaultValue={suggestion?.category ?? "Inspection"} disabled={!!suggestion}>
              {categories.map((category) => <option key={category}>{category}</option>)}
            </select>
          </label>
          <label className="field">Priority
            <select name="priority" className="control" defaultValue="Medium">
              {priorities.map((priority) => <option key={priority}>{priority}</option>)}
            </select>
          </label>
          <label className="field">Due date
            <input name="due_date" type="date" required className="control" defaultValue={suggestion?.due_date || due || today()} />
          </label>
          <label className="field">Assigned technician
            <input name="technician" required className="control" maxLength={120} />
          </label>
          <label className="field full">Description
            <textarea name="description" className="control" required rows={2} maxLength={600} defaultValue={suggestion?.description} />
          </label>
          <label className="field full">Notes
            <textarea name="notes" className="control" rows={2} maxLength={2000} />
          </label>
        </div>
        {(suggestion?.prediction_id || prediction) && <p className="subtle">Linked to prediction #{suggestion?.prediction_id ?? prediction}</p>}
        {create.error && <Issue error={create.error} />}
        <div className="actions justify-end">
          <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={create.isPending}>Back</Button>
          <Button type="submit" disabled={create.isPending || !asset}>
            {create.isPending ? "Creating…" : "Create work order"}
          </Button>
        </div>
      </form>
    </Modal>
  </>;
}

export function activeOrder(item: WorkOrder) {
  return !["Completed", "Cancelled"].includes(item.status);
}

export function Due({ item }: { item: WorkOrder }) {
  const now = today();
  return <span className="actions">
    {date(item.due_date)}
    {activeOrder(item) && item.due_date <= now && <Badge value={item.due_date < now ? "Overdue" : "Due"} />}
  </span>;
}

function OrderBoard({ items }: { items: WorkOrder[] }) {
  return <div className="board">
    {statuses.map((status) => {
      const group = items.filter((entry) => entry.status === status);
      return <section key={status}>
        <div className="actions spread"><h3>{status}</h3><span>{group.length}</span></div>
        {group.map((order) => <Link key={order.id} href={"/work-orders/" + order.id}>
          <div className="actions spread"><span className="mono">WO-{order.id}</span><Badge value={order.priority} /></div>
          <strong>{order.description}</strong>
          <p>{order.equipment_id} · {order.technician}</p>
          <Due item={order} />
        </Link>)}
      </section>;
    })}
  </div>;
}

export function OrderHistory({ filters, board = false }: {
  filters: Filters & { priority?: string }; board?: boolean;
}) {
  const limit = board ? 50 : 10;
  const [offset, setOffset] = useState(0);
  const orders = useRecord<Page<WorkOrder>>("/maintenance", { ...filters, limit, offset }, { refetchInterval: 20_000 });
  return <Panel title={board ? "Work-order board" : "Work-order history"}
    note={board ? "Select a card to review the order or change its status. Columns show this page of results." : "Filter dates refer to due dates."}>
    {orders.error ? <Issue error={orders.error} retry={orders.refetch} /> :
      !orders.data ? <Loading /> : !orders.data.total ? <Empty>No matching work orders.</Empty> : <>
        {board ? <OrderBoard items={orders.data.items} /> :
          <Table label="Work orders" columns={["Work order", "Equipment", "Category", "Priority", "Technician", "Due date", "Status"]}>
            {orders.data.items.map((item) => <tr key={item.id}>
              <td className="wrap-cell">
                <Link className="text-link mono" href={"/work-orders/" + item.id}>WO-{item.id}</Link>
                <p>{item.description}</p>
              </td>
              <td><Link className="text-link mono" href={"/equipment/" + item.equipment_id}>{item.equipment_id}</Link></td>
              <td>{item.category}</td><td><Badge value={item.priority} /></td><td className="wrap-cell">{item.technician}</td>
              <td><Due item={item} /></td><td><Badge value={item.status} /></td>
            </tr>)}
          </Table>}
        <Pager offset={offset} limit={limit} total={orders.data.total} onChange={setOffset} />
      </>}
  </Panel>;
}
