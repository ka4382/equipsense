"use client";

import { useState } from "react";
import Link from "next/link";
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { NewOrder, Due, ServiceTabs } from "@/components/orders";
import { Button } from "@/components/ui/button";
import { Empty, Issue, Loading } from "@/components/ui/states";
import { Badge, Heading, Pager, Panel } from "@/components/workspace";
import type { Page, WorkOrder } from "@/lib/contracts";
import { date, today } from "@/lib/format";
import { useRecord } from "@/lib/session";
import { cn } from "@/lib/utils";

function dateKey(day: Date) { return format(day, "yyyy-MM-dd"); }

export default function CalendarPage() {
  const [selected, setSelected] = useState(today);
  const [offset, setOffset] = useState(0);
  const month = parseISO(selected);
  const start = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
  const end = endOfWeek(endOfMonth(month), { weekStartsOn: 1 });
  const days = eachDayOfInterval({ start, end });
  const orders = useRecord<Page<WorkOrder>>("/maintenance", {
    from_date: dateKey(start), to_date: dateKey(end), limit: 500, offset,
  });
  const entries = orders.data?.items ?? [];
  const focused = entries.filter((row) => row.due_date === selected);
  function jump(value: string) {
    setSelected(value);
    setOffset(0);
  }

  return <>
    <Heading title="Maintenance calendar" subtitle="Review work by due date. Select a day to see its orders.">
      <NewOrder due={selected} />
    </Heading>
    <ServiceTabs active="/maintenance/calendar" />
    <div className="primary-grid">
      <Panel title={format(month, "MMMM yyyy")} actions={<>
        <Button type="button" variant="outline" size="small" onClick={() => jump(today())}>Today</Button>
        <Button type="button" variant="outline" size="small" aria-label="Previous month"
          onClick={() => jump(dateKey(addMonths(month, -1)))}><ChevronLeft /></Button>
        <Button type="button" variant="outline" size="small" aria-label="Next month"
          onClick={() => jump(dateKey(addMonths(month, 1)))}><ChevronRight /></Button>
      </>}>
        {orders.error ? <Issue error={orders.error} retry={orders.refetch} /> : !orders.data ? <Loading /> : <>
          <div className="calendar">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => <strong key={name}>{name}</strong>)}
            {days.map((day) => {
              const key = dateKey(day);
              const items = entries.filter((row) => row.due_date === key);
              return <button type="button" key={key} aria-pressed={key === selected} aria-current={key === today() ? "date" : undefined}
                aria-label={date(key) + ", " + items.length + " work orders"} onClick={() => jump(key)}
                className={cn(day.getMonth() !== month.getMonth() && "other-month")}>
                <span>{day.getDate()}</span>
                {items.length > 0 && <span className="day-tasks">
                  <span>{items.length}</span><span>{items[0].equipment_id}</span>
                </span>}
              </button>;
            })}
          </div>
          {orders.data.total > 500 && <Pager offset={offset} limit={500} total={orders.data.total} onChange={setOffset} />}
        </>}
      </Panel>
      <Panel title={date(selected)} note={focused.length + " orders due"}>
        {!focused.length ? <Empty>No work orders for this date.</Empty> :
          <ul className="agenda">{focused.map((item) => <li key={item.id}>
            <Link href={"/work-orders/" + item.id}>
              <div className="actions spread"><span className="mono text-link">WO-{item.id} · {item.equipment_id}</span>
                <Badge value={item.status} /></div>
              <p>{item.description}</p><Due item={item} />
            </Link>
          </li>)}</ul>}
      </Panel>
    </div>
  </>;
}
