"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, Plus, Upload } from "lucide-react";
import type { Equipment, Page } from "@/lib/contracts";
import { date, timestamp } from "@/lib/format";
import { useRecord, useSession } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { Empty, Issue, Loading } from "@/components/ui/states";
import { Badge, Export, Heading, Pager, Panel, Table } from "@/components/workspace";

const pageSize = 10;

export default function Inventory() {
  const { admin, canWrite } = useSession();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ q: "", status: "", sort: "id", direction: "asc", offset: 0 });
  const records = useRecord<Page<Equipment>>("/equipment", { ...query, limit: pageSize }, { refetchInterval: 20_000 });

  useEffect(() => {
    const timer = setTimeout(() => setQuery((current) =>
      current.q === search.trim() ? current : { ...current, q: search.trim(), offset: 0 }
    ), 240);
    return () => clearTimeout(timer);
  }, [search]);

  function sortHeader(field: string, title: string) {
    const asc = query.sort === field && query.direction === "asc";
    const Icon = field !== query.sort ? ArrowUpDown : asc ? ArrowUp : ArrowDown;
    return <button type="button" className="row" aria-label={"Sort by " + title}
      onClick={() => setQuery({ ...query, sort: field, direction: asc ? "desc" : "asc", offset: 0 })}>
      {title}<Icon size={14} />
    </button>;
  }

  return <>
    <Heading title="Equipment" subtitle="Inventory, operating status and inspection intervals">
      {canWrite && <Button variant="outline" asChild><Link href="/monitoring#import"><Upload />Import readings</Link></Button>}
      <Export kind="equipment" label="Export inventory" />
      {admin && <Button asChild><Link href="/equipment/new"><Plus />Add equipment</Link></Button>}
    </Heading>
    <Panel>
      <div className="filter-bar">
        <label className="field full-mobile grow">Search inventory
          <input type="search" className="control" placeholder="ID, name, model or location" value={search}
            onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label className="field full-mobile">Status
          <select className="control" value={query.status}
            onChange={(event) => setQuery({ ...query, status: event.target.value, offset: 0 })}>
            <option value="">All statuses</option>
            <option value="active">Active</option><option value="offline">Offline</option><option value="archived">Archived</option>
          </select>
        </label>
      </div>
      {records.error ? <Issue error={records.error} retry={records.refetch} /> : !records.data ? <Loading /> :
        !records.data.total ? <Empty>No matching equipment. Check the search or status filter.</Empty> : <>
          <Table label="Equipment inventory" columns={[
            sortHeader("id", "Equipment ID"), sortHeader("name", "Name"), sortHeader("location", "Location"),
            sortHeader("status", "Status"), "Risk", "Last reading (UTC)", "Next service",
          ]}>
            {records.data.items.map((item) => <tr key={item.id}>
              <td><Link className="mono text-link" href={"/equipment/" + item.id}>{item.id}</Link></td>
              <td className="wrap-cell"><Link className="font-semibold" href={"/equipment/" + item.id}>{item.name}</Link>
                <p className="micro">{item.model} · Type {item.product_type}</p></td>
              <td className="wrap-cell">{item.location}</td>
              <td><Badge value={item.status} /></td><td><Badge value={item.risk} /></td>
              <td>{timestamp(item.last_reading)}</td><td>{item.status === "archived" ? "—" : date(item.next_due)}</td>
            </tr>)}
          </Table>
          <Pager offset={query.offset} limit={pageSize} total={records.data.total}
            onChange={(offset) => setQuery({ ...query, offset })} />
        </>}
    </Panel>
    <p className="micro">Inventory export includes all equipment, including archived records. Use Reports to export a selected asset.</p>
  </>;
}
