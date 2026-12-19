"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Gauge, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, Issue } from "@/components/ui/states";
import { EquipmentPicker, Heading, Panel } from "@/components/workspace";
import { Observations, Result } from "@/components/observations";
import type { Equipment, Prediction, Sensors } from "@/lib/contracts";
import { measureNames, measures } from "@/lib/format";
import { useRecord, useSession, useWrite } from "@/lib/session";

const normal = { air_temp: 300, process_temp: 310, rpm: 1500, torque: 40, tool_wear: 60 };
const elevated = { air_temp: 302, process_temp: 310, rpm: 1300, torque: 70, tool_wear: 220 };

function sample(input: Sensors) {
  return Object.fromEntries(measureNames.map((key) => [key, String(input[key])]));
}

export default function Predictions() {
  const { canWrite } = useSession();
  const params = useSearchParams();
  const [equipment, setEquipment] = useState(params.get("equipment_id") ?? "");
  const [values, setValues] = useState<Record<string, string>>({});
  const item = useRecord<Equipment>("/equipment/" + encodeURIComponent(equipment), {}, { enabled: !!equipment });
  const save = useWrite<Prediction>("Prediction saved.");
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const recorded = new FormData(event.currentTarget).get("recorded_at");
    const body = {
      equipment_id: equipment,
      ...Object.fromEntries(measureNames.map((key) => [key, Number(values[key])])),
      recorded_at: recorded ? new Date(String(recorded) + "Z").toISOString() : null,
    };
    save.mutate({ path: "/predictions", body });
  }
  return <>
    <Heading title="Failure prediction" subtitle="Classify a single reading. Scores do not estimate remaining service life.">
      <Button variant="outline" asChild><Link href="/predictions/history"><History />Prediction history</Link></Button>
    </Heading>
    {!canWrite ? <>
      <p className="notice">Read-only access. Select a saved prediction to examine the score, threshold and inputs.</p>
      <Observations filters={{ equipment_id: equipment }} />
    </> : <div className="split-grid">
      <Panel title="Sensor input" note="Each submission saves both the reading and the prediction.">
        <form onSubmit={submit} className="panel-body stack">
          <div className="field">
            <span>Equipment</span>
            <EquipmentPicker value={equipment} required active onChange={(id) => { setEquipment(id); save.reset(); }} />
            {item.data && <small>Product type {item.data.product_type} · {item.data.location}</small>}
            {item.error && <Issue error={item.error} retry={item.refetch} />}
          </div>
          <div>
            <p className="micro mb-2">Load sample measurements. The model evaluates your selected product type.</p>
            <div className="actions">
              <Button type="button" size="small" variant="outline" onClick={() => { setValues(sample(normal)); save.reset(); }}>Normal example</Button>
              <Button type="button" size="small" variant="outline" onClick={() => { setValues(sample(elevated)); save.reset(); }}>Elevated example</Button>
            </div>
          </div>
          <div className="fields">
            {measureNames.map((key) => {
              const field = measures[key];
              return <label key={key} className="field">{field.label} ({field.unit})
                <input type="number" className="control" required min={field.min} max={field.max} step="any"
                  name={key} value={values[key] ?? ""} placeholder={field.min + "–" + field.max}
                  onChange={(event) => { setValues({ ...values, [key]: event.target.value }); save.reset(); }} />
              </label>;
            })}
            <label className="field">Recorded at (UTC)
              <input className="control" type="datetime-local" name="recorded_at" onChange={() => save.reset()} />
              <small>Leave blank for the current time.</small>
            </label>
          </div>
          {save.error && <Issue error={save.error} />}
          <Button type="submit" disabled={save.isPending || !equipment || item.data?.status !== "active"}>
            <Gauge />{save.isPending ? "Classifying…" : "Save prediction"}
          </Button>
        </form>
      </Panel>
      <Panel title="Prediction result" note={save.data ? "Saved as #" + save.data.id : "Model output for this submission"}>
        {save.data ? <div className="panel-body"><Result item={save.data} /></div> :
          <Empty>{save.isPending ? "Evaluating measurements…" : "Save a reading to see its classification and risk band."}</Empty>}
        <div className="panel-footer micro">
          The score is uncalibrated. <Link href="/model-performance" className="text-link">See model evaluation</Link>
        </div>
      </Panel>
    </div>}
  </>;
}
