import { AlertTriangle, CircleDashed, LoaderCircle, RefreshCw } from "lucide-react";

export function Loading({ label = "Loading records" }: { label?: string }) {
  return <div className="state" role="status"><LoaderCircle className="spin" aria-hidden /> {label}…</div>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="state"><CircleDashed aria-hidden /> <span>{children}</span></div>;
}

export function Issue({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div className="issue" role="alert">
      <AlertTriangle aria-hidden />
      <span>{error.message}</span>
      {retry && <button type="button" onClick={() => retry()}><RefreshCw aria-hidden /> Retry</button>}
    </div>
  );
}
