import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Brand } from "@/components/ui/brand";
import { repository } from "@/lib/utils";
import { Navigation } from "./navigation";
import "./site.css";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <div className="site">
    <Navigation />
    <main id="main">{children}</main>
    <footer>
      <div className="page-wrap actions spread">
        <Brand />
        <p>Educational workspace with simulated equipment.</p>
        <nav className="actions" aria-label="Footer">
          <Link href="/about">About</Link>
          <Link href="/docs">Docs</Link>
          <a className="row" href={repository}>GitHub <ArrowUpRight /></a>
        </nav>
      </div>
    </footer>
  </div>;
}
