import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, ShieldCheck } from "lucide-react";
import { DemoButton } from "@/components/demo-button";
import { Button } from "@/components/ui/button";
import { repository } from "@/lib/utils";
import { Features, Workflow } from "./sections";

export default function Home() {
  return <>
    <section className="hero">
      <div className="page-wrap">
        <div className="hero-copy">
          <div className="eyebrow">Industrial equipment intelligence</div>
          <h1>Spot equipment risk.<br /><span>Plan maintenance.</span></h1>
          <p>Monitor sensor readings, investigate unusual conditions and turn the right alerts into work orders.</p>
          <div className="actions">
            <DemoButton />
            <Button asChild size="large" variant="outline"><Link href="/register">Get started <ArrowUpRight /></Link></Button>
          </div>
          <div className="row hero-note"><ShieldCheck /> Read-only demo · Simulated equipment</div>
        </div>
        <Image src="/motor.svg" alt="Electric motor cutaway with torque, speed and temperature measurement points" width={692} height={500} priority unoptimized />
      </div>
    </section>
    <section className="preview">
      <div className="page-wrap">
        <div className="section-heading">
          <div><span className="eyebrow">Operations dashboard</span><h2>See which assets need attention.</h2></div>
          <Link className="text-link row" href="/features">All features <ArrowRight /></Link>
        </div>
        <div className="preview-window">
          <Image src="/dashboard.png" alt="EquipSense dashboard showing saved sample sensor trends, risk distribution and open work" width={1536} height={864} unoptimized />
        </div>
      </div>
    </section>
    <section className="page-wrap site-section">
      <Features brief />
    </section>
    <section className="workflow-section">
      <div className="page-wrap site-section">
        <div className="section-heading">
          <div><span className="eyebrow">Workflow</span><h2>From measurements to a maintenance plan</h2></div>
          <Link href="/how-it-works" className="row text-link">How it works <ArrowRight /></Link>
        </div>
        <Workflow brief />
      </div>
    </section>
    <section className="page-wrap site-section tech">
      <div><span className="eyebrow">Under the hood</span><h2>One record across web and Windows</h2></div>
      <p>Next.js and C# WPF share a FastAPI service, a SQLite database and a scikit-learn classifier trained on the synthetic UCI AI4I 2020 dataset.</p>
      <Button asChild variant="outline"><a href={repository}>View on GitHub <ArrowUpRight /></a></Button>
    </section>
  </>;
}
