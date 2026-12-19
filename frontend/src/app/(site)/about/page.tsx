import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { dataset, repository } from "@/lib/utils";
import { Intro, SiteAction } from "../sections";

export const metadata = { title: "About the project" };

export default function About() {
  return <>
    <Intro eyebrow="About EquipSense" title="Why connect measurements with maintenance?">
      An unusual reading is only useful when someone can trace it back to an asset, verify its context and follow up.
    </Intro>
    <div className="page-wrap site-section editorial">
      <article>
        <h2>The problem</h2>
        <p>Maintenance teams balance missed faults against unnecessary inspections. In a motor workshop, for example, an unusual torque reading may merit a second look before the team schedules a repair. A spreadsheet of isolated readings can lose that decision history.</p>
        <h2>Design goals</h2>
        <p>EquipSense is an educational example of that review process. It keeps the inputs, classification, rule evidence, human decision and work-order history together. You can test the workflow with simulated equipment on one machine.</p>
        <h2>System architecture</h2>
        <p>A Next.js workspace and a native C# WPF client both connect to FastAPI. The service checks permissions, validates readings, runs the model and stores the results in SQLite. The same service owns the scheduling policy and troubleshooting rules.</p>
        <h2>What the classifier can tell you</h2>
        <p>The <a href={dataset}>UCI AI4I 2020 dataset</a> contains synthetic observations. The training pipeline compares classifiers on validation data, then evaluates the selected model on a held-out split. The output is a classification score for a reading. It cannot predict when a machine will fail.</p>
        <h2>Where to go next</h2>
        <p>Before considering operational use, collect representative equipment data, validate by asset and time, quantify false-alarm costs and involve domain experts in reviewing each rule.</p>
      </article>
      <aside><h2>Explore the project</h2>
        <Link href="/model-performance">Model performance <ArrowUpRight /></Link>
        <Link href="/how-it-works">Workflow <ArrowUpRight /></Link>
        <Link href="/docs">Documentation <ArrowUpRight /></Link>
        <a href={repository}>Source on GitHub <ArrowUpRight /></a>
      </aside>
    </div>
    <SiteAction />
  </>;
}
