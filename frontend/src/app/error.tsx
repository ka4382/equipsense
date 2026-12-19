"use client";

import { Issue } from "@/components/ui/states";

export default function PageError({ reset }: { reset: () => void }) {
  return <main className="page-wrap py-10" id="main">
    <h1>Unable to open this page</h1>
    <Issue error={new Error("Refresh this view or check your connection to the local services.")} retry={reset} />
  </main>;
}
