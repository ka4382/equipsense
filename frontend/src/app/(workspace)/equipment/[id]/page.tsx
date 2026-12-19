"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Archive, Gauge, Pencil, ScanSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Issue, Loading } from "@/components/ui/states";
import { Badge, Heading, Panel } from "@/components/workspace";
import { Observations } from "@/components/observations";
import { OrderHistory } from "@/components/orders";
import type { Equipment } from "@/lib/contracts";
import { date, score, timestamp } from "@/lib/format";
import { useRecord, useSession, useWrite } from "@/lib/session";

const views = ["Sensor history", "Prediction history", "Maintenance history"];

export default function EquipmentDetails() {
  const { admin, canWrite } = useSession();
  const { id } = useParams<{ id: string }>();
  const [confirm, setConfirm] = useState(false);
  const [tab, setTab] = useState(views[0]);
  const path = "/equipment/" + encodeURIComponent(id);
  const record = useRecord<Equipment>(path, {}, { refetchInterval: 15_000 });
  const archive = useWrite("Equipment archived.", () => setConfirm(false));
  if (record.error) return <Issue error={record.error} retry={record.refetch} />;
  if (!record.data) return <Loading label="Loading equipment" />;
  const item = record.data;
  const details = [
    ["Model", item.model], ["Location", item.location], ["Product type", item.product_type],
    ["Commissioned", date(item.commissioned_on)], ["Last inspection", date(item.last_inspection)],
    ["Service interval", item.interval_days + " days"], ["Next service", item.status === "archived" ? "—" : date(item.next_due)],
    ["Last reading (UTC)", timestamp(item.last_reading)], ["Risk score", score(item.score)],
  ];
  return <>
    <Heading title={item.name} back={["Equipment", "/equipment"]}
      subtitle={<span className="actions"><span className="mono">{item.id}</span><Badge value={item.status} /><Badge value={item.risk} /></span>}>
      {admin && item.status !== "archived" && <>
        <Button variant="outline" type="button" onClick={() => { archive.reset(); setConfirm(true); }}><Archive />Archive</Button>
        <Button variant="outline" asChild><Link href={path + "/edit"}><Pencil />Edit equipment</Link></Button>
      </>}
      {canWrite && item.status === "active" && <Button asChild><Link href={"/predictions?equipment_id=" + item.id}>
        <Gauge />New prediction
      </Link></Button>}
    </Heading>
    <Panel title="Asset record" actions={<Link className="row text-link" href={"/troubleshooting?equipment_id=" + item.id}>
      <ScanSearch />Troubleshooting
    </Link>}>
      <dl className="details panel-body">{details.map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      )}</dl>
      {item.notes && <p className="panel-footer subtle whitespace-pre-wrap">{item.notes}</p>}
    </Panel>
    <div className="tabs">
      {views.map((name) => <button type="button" key={name} aria-pressed={tab === name}
        onClick={() => setTab(name)}>{name}</button>)}
    </div>
    {tab === views[2] ? <OrderHistory filters={{ equipment_id: item.id }} /> :
      <Observations key={tab} filters={{ equipment_id: item.id }} sensors={tab === views[0]} />}
    <Confirm title={"Archive " + item.id + "?"} description="History will remain available. Archived assets cannot be edited or receive new readings."
      open={confirm} close={() => setConfirm(false)} action="Archive equipment" danger pending={archive.isPending}
      onConfirm={() => archive.mutate({ path: path + "/archive", method: "PATCH" })}>
      {archive.error && <Issue error={archive.error} />}
    </Confirm>
  </>;
}
