import Link from "next/link";
import { Activity, ArrowRight, CalendarDays, ClipboardCheck, FileChartColumn, Gauge, History, ScanSearch, Waypoints, ChartNoAxesCombined, Waves } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DemoButton } from "@/components/demo-button";

type Entry = [LucideIcon, string, string, string];

const features: Entry[] = [
  [Activity, "Equipment monitoring", "Check temperature, speed, torque and tool wear against earlier readings for each asset.", "/monitoring"],
  [Gauge, "Failure classification", "Compare a model score with its validation threshold. Keep the input and result together.", "/predictions"],
  [CalendarDays, "Maintenance scheduling", "Review interval-based inspections and upcoming work on the calendar.", "/maintenance/calendar"],
  [ClipboardCheck, "Work orders", "Assign a technician, set a due date and record each hand-off through completion.", "/work-orders"],
  [ScanSearch, "Guided troubleshooting", "Trace an observation to a rule, inspect the measurements and request a review.", "/troubleshooting"],
  [ChartNoAxesCombined, "Analytics", "Filter sensor trends and risk distribution by date and equipment.", "/analytics"],
  [Waves, "Sensor simulation", "Play a repeatable series of ordinary readings or introduce heat, wear or torque changes.", "/monitoring"],
  [FileChartColumn, "Reports and exports", "Review a filtered report, print it or export the records for Power BI.", "/reports"],
  [History, "Audit history", "Administrators can follow changes across accounts and equipment.", "/admin/audit-logs"],
];

export function Features({ brief = false }: { brief?: boolean }) {
  return <div className="feature-grid">
    {features.slice(0, brief ? 3 : undefined).map(([Icon, title, copy, href]) =>
      <Link href={href} key={title}>
        <div className="row spread"><Icon /><ArrowRight /></div>
        <h2>{title}</h2>
        <p>{copy}</p>
      </Link>
    )}
  </div>;
}

const steps = [
  ["Capture", "Sensor data", "Enter one reading, import CSV rows or run a repeatable simulation."],
  ["Capture", "Validation", "Check the asset, timestamp, product type and measurement ranges before saving."],
  ["Capture", "Features", "Prepare the same input fields and transformations used in model training."],
  ["Evaluate", "Inference", "Run the saved classifier to obtain a score for the current reading."],
  ["Evaluate", "Risk assessment", "Compare the score with the model threshold and the workspace review bands."],
  ["Evaluate", "Recommendation", "Combine the review policy with interval checks and explainable diagnostic rules."],
  ["Act", "Human review", "Inspect the supporting measurement history before approving any suggested work."],
  ["Act", "Work order", "Record the technician, priority and due date, then track progress to completion."],
  ["Act", "History and analytics", "Revisit results, work-order events and alert history in reports."],
];

export function Workflow({ brief = false }: { brief?: boolean }) {
  const stages = [
    [Activity, "Capture readings", "Import a CSV, run a simulation or enter validated measurements."],
    [Waypoints, "Assess the signal", "Compare a failure score with a threshold and inspect the supporting evidence."],
    [ClipboardCheck, "Review the work", "Approve a suggestion, assign a technician and follow the order to completion."],
  ] as const;
  return <div className="stage-grid">
    {stages.map(([Icon, title, sentence], index) => <section key={title}>
      <div className="row"><Icon /><span className="mono">0{index + 1}</span></div>
      <h2>{title}</h2>
      {brief ? <p>{sentence}</p> : <ol>
        {steps.slice(index * 3, index * 3 + 3).map(([, label, body]) =>
          <li key={label}><h3>{label}</h3><p>{body}</p></li>
        )}
      </ol>}
    </section>)}
  </div>;
}

export function Intro({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }) {
  return <div className="intro">
    <div className="page-wrap">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  </div>;
}

export function SiteAction() {
  return <section className="site-cta">
    <div className="page-wrap actions spread">
      <div><h2>Inspect the sample fleet</h2><p>Explore a read-only workspace with simulated measurements.</p></div>
      <div className="actions"><DemoButton /><Button asChild size="large" variant="outline"><Link href="/docs">Read the guide</Link></Button></div>
    </div>
  </section>;
}
