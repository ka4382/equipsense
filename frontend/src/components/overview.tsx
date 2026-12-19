"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { Activity, ArrowUpRight, Boxes, ClipboardList, Download, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import type { Filters, Prediction, Sensors, Summary } from "@/lib/contracts";
import { measureNames, measures, score, time, timestamp } from "@/lib/format";
import { useRecord } from "@/lib/session";
import { trendsCSV } from "@/lib/trends";
import { Button } from "./ui/button";
import { Empty, Issue, Loading } from "./ui/states";
import { Badge, FilterBar, Heading, Panel, Refresh, Table } from "./workspace";
import "./overview.css";

const SensorChart = dynamic(() => import("./charts").then((module) => module.SensorChart), {
  ssr: false, loading: () => <Loading label="Drawing sensor trend" />,
});
const RiskChart = dynamic(() => import("./charts").then((module) => module.RiskChart), {
  ssr: false, loading: () => <Loading label="Drawing distribution" />,
});

function Metrics({ info }: { info: Summary }) {
  const cards = [
    { title: "Total equipment", count: info.total, link: "/equipment", Icon: Boxes, variant: "blue", note: info.recent + " reporting in 24h" },
    { title: "Needs review", count: info.review, link: "/predictions/history", Icon: Activity, variant: "warn", note: info.normal + " in normal range" },
    { title: "Elevated risk", count: info.elevated, link: "/alerts", Icon: TriangleAlert, variant: "bad", note: info.active_alerts + " active alerts" },
    { title: "Open work orders", count: info.open_orders, link: "/work-orders", Icon: ClipboardList, variant: "teal", note: info.overdue + " overdue" },
  ];
  return <div className="metric-grid">{cards.map(({ title, count, link, Icon, variant, note }) =>
    <Link key={title} href={link} className={"metric panel " + variant}>
      <div className="row spread"><span>{title}</span><span><Icon /></span></div>
      <strong>{count}</strong><span>{note}</span>
    </Link>
  )}</div>;
}

function TrendExport({ rows }: { rows: Prediction[] }) {
  function save() {
    try {
      const link = document.createElement("a");
      const blob = new Blob([trendsCSV(rows)], { type: "text/csv;charset=utf-8" });
      link.href = URL.createObjectURL(blob);
      link.download = "equipsense-trends.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      toast.success("Trend CSV download started.");
    } catch {
      toast.error("Could not download trends. Retry the export.");
    }
  }
  return <Button variant="outline" type="button" onClick={save} disabled={!rows.length}><Download />Export trends</Button>;
}

function Breakdown({ rows }: { rows: Prediction[] }) {
  if (!rows.length) return null;
  return <Panel title="Measurement summary" note="Computed from the filtered samples in the chart.">
    <Table label="Measurement statistics" columns={["Measurement", "Minimum", "Mean", "Maximum", "Unit"]}>
      {measureNames.map((key) => {
        const values = rows.map((row) => row[key]);
        const average = values.reduce((sum, value) => sum + value, 0) / rows.length;
        return <tr key={key}><td>{measures[key].label}</td><td>{Math.min(...values)}</td>
          <td>{average.toFixed(2)}</td><td>{Math.max(...values)}</td><td>{measures[key].unit}</td></tr>;
      })}
    </Table>
  </Panel>;
}

export function Overview({ analytics = false }: { analytics?: boolean }) {
  const [filters, setFilters] = useState<Filters>({});
  const [metric, setMetric] = useState<keyof Sensors>("process_temp");
  const summary = useRecord<Summary>("/dashboard/summary", filters, { refetchInterval: 10_000 });
  const trends = useRecord<Prediction[]>("/dashboard/trends", filters, { refetchInterval: 10_000 });
  function refresh() {
    void summary.refetch();
    void trends.refetch();
  }
  const rows = trends.data ?? [];
  const simulated = rows.some((row) => ["simulation", "simulator"].includes(row.source));
  return <>
    <Heading title={analytics ? "Analytics" : "Dashboard"} subtitle={<span className="overview-subtitle">
      {summary.data && <span>Updated {time(summary.data.updated_at)} UTC</span>}
      {simulated && <span>Includes simulated readings</span>}
    </span>}>
      <TrendExport rows={rows} />
      <Refresh busy={summary.isFetching || trends.isFetching} onClick={refresh} />
    </Heading>
    <FilterBar filters={filters} set={setFilters} status />
    {summary.error && <Issue error={summary.error} retry={refresh} />}
    {trends.error && <Issue error={trends.error} retry={refresh} />}
    {summary.isPending || trends.isPending ? <Loading label="Loading dashboard" /> :
      summary.data && trends.data && <>
        <Metrics info={summary.data} />
        <div className="visual-grid">
          <Panel title="Sensor trend" note={rows.length + " recent readings"} actions={
            <select className="control metric-select" value={metric} aria-label="Sensor measurement"
              onChange={(event) => setMetric(event.target.value as keyof Sensors)}>
              {measureNames.map((key) => <option key={key} value={key}>{measures[key].label}</option>)}
            </select>}>
            <SensorChart rows={rows} metric={metric} individual={!!filters.equipment_id} />
          </Panel>
          <Panel title="Risk distribution" note="Latest reading per asset">
            <RiskChart summary={summary.data} />
          </Panel>
        </div>
        {analytics && <Breakdown rows={rows} />}
        <Panel title="Recent sensor activity" actions={<Link className="row text-link" href="/predictions/history">View history <ArrowUpRight /></Link>}>
          {!rows.length ? <Empty>No sensor activity in this period.</Empty> :
            <Table label="Recent sensor activity" columns={["Equipment", "Recorded (UTC)", "Process (K)", "Speed (rpm)", "Torque (Nm)", "Source", "Score", "Risk"]}>
              {rows.slice(-6).reverse().map((row) => <tr key={row.id}>
                <td><Link className="text-link mono" href={"/equipment/" + row.equipment_id}>{row.equipment_id}</Link></td>
                <td>{timestamp(row.recorded_at)}</td><td>{row.process_temp}</td><td>{row.rpm}</td><td>{row.torque}</td>
                <td className="capitalize">{row.source}</td><td className="mono">{score(row.score)}</td>
                <td><Badge value={row.risk} /></td>
              </tr>)}
            </Table>}
        </Panel>
        <p className="micro">The dashboard refreshes every 10 seconds. Dates filter readings, alert creation and work-order due dates in UTC.
          The trend export includes the most recent 200 matching readings.</p>
      </>}
  </>;
}
