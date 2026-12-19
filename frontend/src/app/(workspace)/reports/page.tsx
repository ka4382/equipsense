"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, Issue, Loading } from "@/components/ui/states";
import { Export, FilterBar, Heading, Pager, Panel, Refresh, Table } from "@/components/workspace";
import type { Filters, Page } from "@/lib/contracts";
import { useRecord } from "@/lib/session";

type Kind = "equipment" | "readings" | "predictions" | "maintenance" | "performance" | "alerts" | "model";

const reportTypes: { id: Kind; label: string; note: string; filterable: boolean }[] = [
  { id: "equipment", label: "Equipment", note: "Current inventory, commissioning dates, risk state and next due date.", filterable: true },
  { id: "readings", label: "Readings", note: "Stored sensor measurements with units of K, rpm, Nm and min.", filterable: true },
  { id: "predictions", label: "Predictions", note: "Flattened observation and classifier score records.", filterable: true },
  { id: "maintenance", label: "Work orders", note: "Maintenance tasks, priorities, technicians, due dates and completion.", filterable: true },
  { id: "performance", label: "Maintenance summary", note: "Per-equipment order counts, on-time completions and mean close hours.", filterable: true },
  { id: "alerts", label: "Alerts", note: "Risk threshold alerts and acknowledgement history.", filterable: true },
  { id: "model", label: "Model evaluation", note: "Held-out UCI AI4I 2020 metrics and confusion matrix counts.", filterable: false },
];

function formatCell(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toFixed(4).replace(/\.?0+$/, "");
  if (Array.isArray(value)) return value.join("; ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function labelHeader(key: string): string {
  return key.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function ReportsPage() {
  const [kind, setKind] = useState<Kind>("equipment");
  const [filters, setFilters] = useState<Filters>({});
  const [offset, setOffset] = useState(0);
  const limit = 20;
  const active = reportTypes.find((r) => r.id === kind) ?? reportTypes[0];
  const queryFilters = active.filterable ? filters : {};
  const data = useRecord<Page<Record<string, unknown>>>("/reports/" + kind, { ...queryFilters, limit, offset });

  const columns = data.data?.items[0] ? Object.keys(data.data.items[0]) : [];

  function selectKind(next: Kind) {
    setKind(next);
    setOffset(0);
  }

  return <>
    <Heading title="Reports" subtitle="Inspect filtered operational tables, print summaries or export UTF-8 CSV files for Power BI.">
      <Button type="button" variant="outline" onClick={() => window.print()}>
        <Printer />Print view
      </Button>
      <Export kind={kind} filters={queryFilters} label={"Export " + active.label} />
      <Refresh busy={data.isFetching} onClick={data.refetch} />
    </Heading>

    <nav className="tabs" aria-label="Report type">
      {reportTypes.map((item) => (
        <button key={item.id} type="button" aria-current={item.id === kind ? "page" : undefined}
          onClick={() => selectKind(item.id)}>
          {item.label}
        </button>
      ))}
    </nav>

    {active.filterable && <FilterBar filters={filters} set={(next) => { setFilters(next); setOffset(0); }} />}

    <Panel title={active.label} note={active.note}>
      {data.error ? <Issue error={data.error} retry={data.refetch} /> :
        !data.data ? <Loading label="Loading report" /> :
          !data.data.total ? <Empty>No records match the current filters.</Empty> : <>
            <Table label={active.label + " report"} columns={columns.map(labelHeader)}>
              {data.data.items.map((row, idx) => (
                <tr key={String(row.id ?? idx)}>
                  {columns.map((col) => (
                    <td key={col} className={col === "id" || col === "equipment_id" ? "mono" : "wrap-cell"}>
                      {formatCell(row[col])}
                    </td>
                  ))}
                </tr>
              ))}
            </Table>
            <Pager offset={offset} limit={limit} total={data.data.total} onChange={setOffset} />
          </>}
    </Panel>

    <Panel title="Power BI import guide" note="All CSV exports include a UTF-8 BOM and neutralize spreadsheet formula prefixes.">
      <div className="panel-body stack">
        <p className="subtle">
          Export <strong>Equipment</strong>, <strong>Readings</strong>, <strong>Predictions</strong>, <strong>Work orders</strong>, <strong>Alerts</strong> and <strong>Model evaluation</strong> CSVs, then load them via <em>Get Data &rarr; Text/CSV</em> in Power BI Desktop.
        </p>
        <dl className="details">
          <div><dt>Equipment &rarr; Readings</dt><dd>1 : * on <code>equipment.id = readings.equipment_id</code></dd></div>
          <div><dt>Equipment &rarr; Predictions</dt><dd>1 : * on <code>equipment.id = predictions.equipment_id</code></dd></div>
          <div><dt>Equipment &rarr; Work orders</dt><dd>1 : * on <code>equipment.id = maintenance.equipment_id</code></dd></div>
          <div><dt>Predictions &rarr; Alerts</dt><dd>1 : * on <code>predictions.id = alerts.prediction_id</code></dd></div>
          <div><dt>Date slicing</dt><dd>Link a Date dimension to <code>recorded_at</code>, <code>due_date</code> and <code>created_at</code> (UTC).</dd></div>
          <div><dt>Dataset scope</dt><dd>Model metrics reflect the synthetic UCI AI4I 2020 test split, not remaining useful life.</dd></div>
        </dl>
      </div>
    </Panel>
  </>;
}
