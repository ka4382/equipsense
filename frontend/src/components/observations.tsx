"use client";

import { useState } from "react";
import Link from "next/link";
import { ScanSearch } from "lucide-react";
import type { Filters, Page, Prediction } from "@/lib/contracts";
import { measureNames, measures, score, timestamp } from "@/lib/format";
import { useRecord } from "@/lib/session";
import { Modal } from "./ui/dialog";
import { Empty, Issue, Loading } from "./ui/states";
import { Badge, Pager, Panel, Table } from "./workspace";

export function Result({ item }: { item: Prediction }) {
  return <div className="stack">
    <div className="actions spread">
      <div><p className="subtle">Risk score</p>
        <strong className="text-3xl number">{score(item.score)}</strong>
      </div>
      <Badge value={item.risk} />
    </div>
    <div>
      <h3>{item.failure ? "Failure class" : "Non-failure class"}</h3>
      <p className="subtle mt-1">Scores at or above {score(item.threshold)} meet the validation-selected classifier threshold.
        The risk band uses the workspace policy.</p>
    </div>
    <dl className="details">
      <div><dt>Equipment</dt><dd><Link className="text-link mono" href={"/equipment/" + item.equipment_id}>{item.equipment_id}</Link></dd></div>
      <div><dt>Product type</dt><dd>{item.product_type}</dd></div>
      {measureNames.map((key) => <div key={key}><dt>{measures[key].label}</dt>
        <dd>{item[key]} {measures[key].unit}</dd></div>)}
      <div><dt>Source</dt><dd className="capitalize">{item.source}</dd></div>
    </dl>
    {item.contributors.length > 0 && <div>
      <h3>Contributing measurements</h3>
      <ul className="list-disc pl-5 mt-2 subtle">
        {item.contributors.map((note) => <li key={note}>{note}</li>)}
      </ul>
      <p className="micro mt-2">These associations do not establish a cause.</p>
    </div>}
    <div className="subtle">
      <p>{item.model} · {item.version}</p>
      <p>Recorded {timestamp(item.recorded_at)} UTC</p>
      <p>Classified {timestamp(item.created_at)} UTC</p>
    </div>
    <div>
      <p>{item.risk === "Normal" ? "Continue scheduled review." : "Review the sensor history and any open suggestions."}</p>
      <Link href={"/troubleshooting?equipment_id=" + item.equipment_id} className="row text-link mt-2">
        <ScanSearch />Inspect the latest reading
      </Link>
    </div>
  </div>;
}

export function ResultDialog({ item, close }: { item: Prediction; close: () => void }) {
  return <Modal open close={close} title={"Prediction #" + item.id} description="An uncalibrated model score for this reading." wide>
    <Result item={item} />
  </Modal>;
}

export function Observations({ filters, sensors, pageSize = 10, live }: {
  filters: Filters; sensors?: boolean; pageSize?: number; live?: boolean;
}) {
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<Prediction | null>(null);
  const query = useRecord<Page<Prediction>>(sensors ? "/readings" : "/predictions",
    { ...filters, limit: pageSize, offset }, { refetchInterval: live ? 5_000 : 20_000 });
  const columns = sensors
    ? ["Air (K)", "Process (K)", "Speed (rpm)", "Torque (Nm)", "Wear (min)"]
    : ["Class", "Risk", "Score", "Threshold"];
  const title = sensors ? "Sensor readings" : "Saved predictions";
  return <Panel title={title} note={query.data ? query.data.total + " records · UTC" : undefined}>
    {query.error ? <Issue error={query.error} retry={query.refetch} /> : !query.data ? <Loading /> :
      !query.data.total ? <Empty>No matching readings.</Empty> : <>
        <Table label={title} columns={["Equipment", "Recorded", ...columns, "Source", "Prediction"]}>
          {query.data.items.map((row) => <tr key={row.id}>
            <td><Link className="text-link mono" href={"/equipment/" + row.equipment_id}>{row.equipment_id}</Link></td>
            <td>{timestamp(row.recorded_at)}</td>
            {sensors ? measureNames.map((key) => <td key={key}>{row[key]}</td>) : <>
              <td>{row.failure ? "Failure" : "Non-failure"}</td><td><Badge value={row.risk} /></td>
              <td className="mono">{score(row.score)}</td><td className="mono">{score(row.threshold)}</td>
            </>}
            <td className="capitalize">{row.source}</td>
            <td><button type="button" className="text-link" onClick={() => setView(row)}>View #{row.id}</button></td>
          </tr>)}
        </Table>
        <Pager offset={offset} limit={pageSize} total={query.data.total} onChange={setOffset} />
      </>}
    {view && <ResultDialog item={view} close={() => setView(null)} />}
  </Panel>;
}
