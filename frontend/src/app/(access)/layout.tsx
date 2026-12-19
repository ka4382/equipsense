import { Suspense } from "react";
import Image from "next/image";
import { Brand } from "@/components/ui/brand";
import { Loading } from "@/components/ui/states";
import { ThemeToggle } from "@/components/providers";
import "./access.css";

export default function AccessLayout({ children }: { children: React.ReactNode }) {
  return <main id="main" className="access">
    <div className="access-illustration">
      <Brand />
      <div>
        <Image src="/motor.svg" alt="" width={692} height={500} unoptimized priority />
        <h1>Equipment intelligence,<br />from reading to repair.</h1>
        <p>Review operating conditions and coordinate service with your team in one local workspace.</p>
      </div>
      <p>Educational workspace · Simulated equipment</p>
    </div>
    <div className="access-panel">
      <div className="access-tools row"><Brand /><ThemeToggle /></div>
      <Suspense fallback={<Loading label="Opening sign in" />}>{children}</Suspense>
    </div>
  </main>;
}
