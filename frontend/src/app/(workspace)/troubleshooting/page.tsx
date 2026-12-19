"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ClipboardPlus, ScanSearch } from "lucide-react";
import { Observations } from "@/components/observations";
import { NewOrder } from "@/components/orders";
import { Button } from "@/components/ui/button";
import { Empty, Issue, Loading } from "@/components/ui/states";
import { EquipmentPicker, Heading, Pager, Panel } from "@/components/workspace";
import type { Diagnostic, Page, Suggestion } from "@/lib/contracts";
import { timestamp } from "@/lib/format";
import { useRecord, useSession, useWrite } from "@/lib/session";

function Findings({ item }: { item: Diagnostic }) {
  const { canWrite } = useSession();
  const request = useWrite<Suggestion>("Suggestion ready for review.");
  return <Panel title={"Diagnostic #" + item.id + " · " + item.equipment_id}
    note={timestamp(item.created_at) + " UTC · Saved rule evidence"}>
    <div className="panel-body stack">
      {item.findings.map((finding) => <article key={finding.rule} className="stack">
        <div>
          <span className="mono micro uppercase tracking-wider">Rule · {finding.rule}</span>
          <h3 className="mt-1">{finding.condition}</h3>
          <p className="notice mt-3">{finding.evidence}</p>
        </div>
        <dl className="details">
          <div><dt>Possible contributing factor</dt><dd>{finding.factor}</dd></div>
          <div><dt>Suggested category</dt><dd>{finding.category}</dd></div>
          <div className="full"><dt>Recommended verification</dt><dd>{finding.verification}</dd></div>
          <div className="full"><dt>Escalation</dt><dd>{finding.escalation}</dd></div>
        </dl>
      </article>)}
      {canWrite && <>
        <p className="subtle">Review the first finding with a technician. If the category is already pending, the existing suggestion will be shown.</p>
        {request.error && <Issue error={request.error} />}
        {request.data ? <div className="stack">
          <p className="notice success" role="status">Suggestion #{request.data.id} · {request.data.description}</p>
          <div className="actions">
            <NewOrder suggestion={request.data} />
            <Link className="text-link" href="/maintenance">View maintenance plan</Link>
          </div>
        </div> :
          <div><Button type="button" disabled={request.isPending}
            onClick={() => request.mutate({ path: "/troubleshooting/" + item.id + "/suggest" })}>
            <ClipboardPlus />Create suggestion
          </Button></div>}
      </>}
    </div>
  </Panel>;
}

function DiagnosticLog({ equipment }: { equipment: string }) {
  const { canWrite } = useSession();
  const [selected, select] = useState<Diagnostic>();
  const [offset, setOffset] = useState(0);
  const history = useRecord<Page<Diagnostic>>("/troubleshooting/history", { equipment_id: equipment, limit: 5, offset });
  const run = useWrite<Diagnostic>("Diagnostic saved.", (item) => { select(item); setOffset(0); });
  const item = selected || history.data?.items[0];
  return <>
    <div className="split-grid">
      <div className="stack">
        {canWrite && <Panel title="Guided review" note="Run independent checks on the latest reading. No physical action is taken.">
          <div className="panel-body stack">
            {run.error && <Issue error={run.error} />}
            <div><Button type="button" disabled={!equipment || run.isPending}
              onClick={() => run.mutate({ path: "/troubleshooting", body: { equipment_id: equipment } })}>
              <ScanSearch />{run.isPending ? "Checking…" : "Run diagnostics"}
            </Button></div>
          </div>
        </Panel>}
        <Panel title="Diagnostic history">
          {history.error ? <Issue error={history.error} retry={history.refetch} /> :
            !history.data ? <Loading /> : !history.data.total ? <Empty>No saved checks.</Empty> : <>
              <div className="panel-body stack">
                {history.data.items.map((entry) => <button key={entry.id} type="button"
                  className="text-left" aria-pressed={item?.id === entry.id} onClick={() => select(entry)}>
                  <strong className="text-link">#{entry.id} · {entry.equipment_id}</strong>
                  <p>{entry.findings[0]?.condition}</p>
                  <span className="micro">{timestamp(entry.created_at)} UTC</span>
                </button>)}
              </div>
              <Pager offset={offset} limit={5} total={history.data.total} onChange={(next) => { select(undefined); setOffset(next); }} />
            </>}
        </Panel>
      </div>
      {item ? <Findings key={item.id} item={item} /> :
        <Panel title="Observed conditions"><Empty>Choose equipment to inspect its saved checks.</Empty></Panel>}
    </div>
    {(equipment || item) && <Observations filters={{ equipment_id: equipment || item?.equipment_id }}
      sensors key={equipment || item?.equipment_id} pageSize={5} />}
  </>;
}

export default function Troubleshooting() {
  const params = useSearchParams();
  const [equipment, setEquipment] = useState(params.get("equipment_id") || "");
  return <>
    <Heading title="Troubleshooting" subtitle="Inspect rule evidence separately from the machine learning score." />
    <div className="field max-w-sm">
      <span>Equipment</span>
      <EquipmentPicker value={equipment} onChange={setEquipment} />
    </div>
    <DiagnosticLog equipment={equipment} key={equipment} />
  </>;
}
