"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Gauge, Pause, Play, Square, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Issue, Loading } from "@/components/ui/states";
import { Badge, EquipmentPicker, Export, FilterBar, Heading, Panel } from "@/components/workspace";
import { Observations } from "@/components/observations";
import type { Filters, Simulation } from "@/lib/contracts";
import { useRecord, useSession, useWrite } from "@/lib/session";

const scenarios = [
  ["normal", "Normal operation"], ["heat", "Rising temperature"], ["wear", "Increasing tool wear"],
  ["torque", "Unusual torque"], ["combined", "Multiple anomalies"],
];

function Simulator({ state }: { state: Simulation }) {
  const [code, setCode] = useState(state.equipment_id ?? "");
  const [scenario, setScenario] = useState(state.scenario);
  const [speed, setSpeed] = useState(state.speed);
  const command = useWrite<Simulation>("Simulation updated.");
  const busy = command.isPending;
  const running = state.state === "running";
  const idle = state.state === "stopped";
  const equipment = idle ? code : state.equipment_id || "";
  function control(action: "start" | "stop" | "pause") {
    command.mutate({ path: "/simulation", body: {
      action, equipment_id: equipment, scenario: idle ? scenario : state.scenario, speed,
    } });
  }
  return <Panel title="Telemetry simulator" note="One local stream shared by both clients." actions={<Badge value={state.state} />}>
    <div className="panel-body stack">
      <div className="field"><span>Equipment</span>
        <EquipmentPicker value={equipment} onChange={setCode} required active disabled={!idle || busy} />
      </div>
      <div className="fields">
        <label className="field">Scenario
          <select className="control" value={idle ? scenario : state.scenario} disabled={!idle || busy}
            onChange={(event) => setScenario(event.target.value)}>
            {scenarios.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="field">Speed
          <select className="control" value={running ? state.speed : speed} disabled={running || busy}
            onChange={(event) => setSpeed(Number(event.target.value))}>
            {[1, 2, 5].map((value) => <option key={value} value={value}>{value}×</option>)}
          </select>
        </label>
      </div>
      <p className="subtle">{state.count} samples generated · 5,000 stored simulator rows maximum</p>
      {command.error && <Issue error={command.error} />}
      <div className="actions">
        {running ? <Button type="button" disabled={busy} onClick={() => control("pause")}><Pause />Pause</Button> :
          <Button type="button" disabled={busy || !equipment} onClick={() => control("start")}><Play />{idle ? "Start simulation" : "Resume"}</Button>}
        <Button type="button" variant="outline" disabled={busy || idle} onClick={() => control("stop")}><Square />Stop</Button>
      </div>
    </div>
  </Panel>;
}

function Import() {
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const job = useWrite<{ imported: number }>("CSV import complete.", () => {
    if (ref.current) ref.current.value = "";
    setFile(undefined);
  });
  function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    job.mutate({ path: "/readings/import", body });
  }
  return <div id="import"><Panel title="Import sensor readings" note="The service validates every row before writing the batch.">
    <form onSubmit={upload} className="stack panel-body">
      <label className="field">CSV file
        <input ref={ref} type="file" className="control" aria-label="CSV file" accept=".csv,text/csv" required
          onChange={(event) => { setFile(event.target.files?.[0]); job.reset(); }} />
        <small>UTF-8 · Up to 500 rows and 512 KB</small>
      </label>
      <p className="subtle">Use active equipment IDs and units of K, rpm, Nm and min.
        Include the time zone in recorded_at or leave it blank for now.</p>
      <a className="text-link" href="/readings-template.csv" download>Download CSV template</a>
      {job.error && <Issue error={job.error} />}
      {job.data && <p role="status" className="notice success">Imported {job.data.imported} readings and saved their predictions.</p>}
      <div><Button type="submit" disabled={!file || job.isPending}><Upload />{job.isPending ? "Importing…" : "Import CSV"}</Button></div>
    </form>
  </Panel></div>;
}

export default function Monitoring() {
  const { canWrite } = useSession();
  const [filters, setFilters] = useState<Filters>({});
  const query = useRecord<Simulation>("/simulation", {}, { refetchInterval: 5_000, enabled: canWrite });
  return <>
    <Heading title="Monitoring" subtitle="Stored sensor activity refreshes every five seconds. Simulation is for demonstration only.">
      <Export kind="readings" filters={filters} />
      {canWrite && <Button asChild><Link href="/predictions"><Gauge />Manual reading</Link></Button>}
    </Heading>
    {canWrite && <div className="split-grid">
      {query.error ? <Issue error={query.error} retry={query.refetch} /> :
        query.data ? <Simulator state={query.data} /> : <Loading label="Checking simulation" />}
      <Import />
    </div>}
    <FilterBar filters={filters} set={setFilters} />
    <Observations key={JSON.stringify(filters)} filters={filters} sensors live />
  </>;
}
