import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { repository } from "@/lib/utils";
import { Intro } from "../sections";
import { SwaggerLink } from "./swagger-link";

export const metadata = { title: "Documentation" };

export default function Documentation() {
  return <>
    <Intro eyebrow="Documentation" title="Start with one machine">
      Follow a simulated reading into the review queue. All changes stay in the local database shared with the Windows app.
    </Intro>
    <div className="page-wrap site-section editorial">
      <article>
        <h2>Getting started</h2>
        <p>From a local copy of the repository, run these commands in PowerShell. The setup guide on GitHub lists prerequisites.</p>
        <pre>{String.raw`.\scripts\setup.ps1
.\scripts\train.ps1
.\scripts\start.ps1`}</pre>
        <p>On the home page, choose <strong>Explore live demo</strong> for isolated, read-only examples. To make changes, sign in with a local engineer or administrator account. The setup process stores these credentials privately under <code>.local-prep</code>. New registrations receive viewer access.</p>
        <h2>Register equipment</h2>
        <p>An administrator can open <Link href="/equipment/new">Add equipment</Link> and enter a unique ID, name, model, location, product type and inspection interval. Archiving keeps the history available.</p>
        <h2>Record or import measurements</h2>
        <p>Use <Link href="/predictions">Predictions</Link> for one input or <Link href="/monitoring">Monitoring</Link> for CSV import and simulation. Temperatures use Kelvin, speed uses rpm, torque uses Nm and tool wear uses minutes. Use this CSV header with up to 500 rows.</p>
        <pre>equipment_id,air_temp,process_temp,rpm,torque,tool_wear,recorded_at</pre>
        <p>Use a registered equipment ID and an ISO 8601 timestamp with a UTC offset. The equipment record supplies the product type.</p>
        <h2>Interpret a prediction</h2>
        <p>Compare the score against the saved classifier threshold. Review bands are a separate workspace policy. The <Link href="/model-performance">model benchmark</Link> measures classification on synthetic data. A score does not estimate remaining life or a failure date.</p>
        <h2>Review and schedule</h2>
        <p>Open <Link href="/troubleshooting">Troubleshooting</Link> to inspect the rule evidence. Review a suggestion before creating a work order, assign a technician and set the due date. Move an open order through Scheduled and In Progress to Completed, or cancel it with a reason.</p>
        <h2>Troubleshooting the app</h2>
        <p>If records fail to load, confirm the API is running and retry the page. Check the local terminal for startup errors. For a rejected CSV, check the header, measurement units, timestamps and equipment IDs before retrying.</p>
      </article>
      <aside>
        <h2>Reference</h2>
        <SwaggerLink />
        <a href={repository}>Repository <ArrowUpRight /></a>
        <a href={repository + "/blob/main/docs/api-reference.md"}>API contract <ArrowUpRight /></a>
        <Link href="/model-performance">Model evaluation <ArrowUpRight /></Link>
      </aside>
    </div>
  </>;
}
