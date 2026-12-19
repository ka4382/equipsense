import Link from "next/link";
import { Brand } from "@/components/ui/brand";

export default function NotFound() {
  return <main className="page-wrap py-10 stack" id="main">
    <Brand /><h1>Page not found</h1>
    <p>This link may be out of date. <Link className="text-link" href="/">Go back home</Link></p>
  </main>;
}
