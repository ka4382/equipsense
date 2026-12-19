import { Suspense } from "react";
import { SessionGate } from "@/lib/session";
import { Loading } from "@/components/ui/states";
import { Shell } from "./shell";
import "./workspace.css";

export default function Workspace({ children }: { children: React.ReactNode }) {
  return <SessionGate>
    <Shell><Suspense fallback={<Loading />}>{children}</Suspense></Shell>
  </SessionGate>;
}
