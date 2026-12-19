"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Issue } from "./ui/states";
import { download } from "@/lib/api";
import { useRecord } from "@/lib/session";
import type { Equipment, Filters, Page } from "@/lib/contracts";
import { cn } from "@/lib/utils";

type Children = { children: React.ReactNode };

export function Heading({ title, subtitle, children, back }: {
  title: string; subtitle?: React.ReactNode; children?: React.ReactNode; back?: [string, string];
}) {
  return <header className="heading">
    <div>
      {back && <Link className="back-link" href={back[1]}><ChevronLeft />{back[0]}</Link>}
      <h1>{title}</h1>
      {subtitle && <div className="subtle mt-1">{subtitle}</div>}
    </div>
    {children && <div className="actions">{children}</div>}
  </header>;
}

export function Panel({ title, note, actions, className, children }: Children & {
  title?: React.ReactNode; note?: React.ReactNode; actions?: React.ReactNode; className?: string;
}) {
  return <section className={cn("panel", className)}>
    {title && <div className="panel-title">
      <div><h2>{title}</h2>{note && <p className="subtle mt-1">{note}</p>}</div>
      {actions && <div className="actions">{actions}</div>}
    </div>}
    {children}
  </section>;
}

export function Restricted({ children }: Children) {
  return <Panel><div className="panel-body stack">
    <div className="row"><ShieldCheck /><h1>Access restricted</h1></div>
    <p>{children}</p>
    <Link className="text-link" href="/dashboard">Return to dashboard</Link>
  </div></Panel>;
}

const colors: Record<string, string> = {
  Normal: "good", active: "good", Completed: "good", running: "good", Acknowledged: "good",
  Review: "warn", Scheduled: "warn", High: "warn", paused: "warn", offline: "warn", Due: "warn",
  Elevated: "bad", Overdue: "bad", Critical: "bad", Unread: "bad",
  "In Progress": "blue", Open: "blue", Medium: "blue",
};
export function Badge({ value }: { value: string }) {
  return <span className={cn("badge", colors[value])}>{value}</span>;
}

export function Refresh({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return <Button type="button" variant="outline" disabled={busy} onClick={onClick}>
    <RefreshCw className={busy ? "spin" : ""} />Refresh
  </Button>;
}

export function Export({ kind, filters, label = "Export CSV" }: { kind: string; filters?: Filters; label?: string }) {
  const job = useMutation({
    mutationFn: () => download(kind, filters),
    onSuccess: () => toast.success("CSV download started."),
    onError: (error) => toast.error(error.message),
  });
  return <Button type="button" variant="outline" onClick={() => job.mutate()} disabled={job.isPending}>
    <Download />{job.isPending ? "Preparing CSV…" : label}
  </Button>;
}

export function Pager({ offset, limit, total, onChange }: {
  offset: number; limit: number; total: number; onChange: (offset: number) => void;
}) {
  if (!total) return null;
  return <div className="pager">
    <span>{offset + 1}–{Math.min(offset + limit, total)} of {total}</span>
    <div className="row">
      <Button type="button" size="small" variant="outline" aria-label="Previous page" disabled={offset <= 0}
        onClick={() => onChange(Math.max(0, offset - limit))}><ChevronLeft /></Button>
      <Button type="button" size="small" variant="outline" aria-label="Next page" disabled={offset + limit >= total}
        onClick={() => onChange(offset + limit)}><ChevronRight /></Button>
    </div>
  </div>;
}

export function Table({ label, columns, children }: Children & { label: string; columns: React.ReactNode[] }) {
  return <div className="table-shell" role="region" aria-label={label} tabIndex={0}>
    <table className="data-table">
      <thead><tr>{columns.map((title, index) => <th key={index} scope="col">{title}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
  </div>;
}

export function EquipmentPicker({ value, onChange, required, disabled, active = false }: {
  value: string; onChange: (id: string) => void; required?: boolean; disabled?: boolean; active?: boolean;
}) {
  const [q, setQ] = useState("");
  const list = useRecord<Page<Equipment>>("/equipment", { limit: 500, sort: "name", status: active ? "active" : undefined, q });
  if (list.error) return <Issue error={list.error} retry={list.refetch} />;
  const showSearch = q || (list.data?.total ?? 0) > 500;
  return <div className="equipment-picker">
    {showSearch && <input aria-label="Narrow equipment choices" placeholder="Narrow equipment choices" value={q}
      className="control mb-2" onChange={(event) => setQ(event.target.value)} />}
    <select aria-label="Equipment" className="control" value={value} disabled={disabled || !list.data}
      onChange={(event) => onChange(event.target.value)} required={required}>
      <option value="">{!list.data ? "Loading equipment…" : required ? "Select equipment" : "All equipment"}</option>
      {value && !list.data?.items.some((e) => e.id === value) && <option value={value}>{value}</option>}
      {list.data?.items.map((equipment) =>
        <option key={equipment.id} value={equipment.id}>{equipment.name} · {equipment.id}</option>
      )}
    </select>
  </div>;
}

export function FilterBar({ filters, set, status, children }: {
  filters: Filters; set: (filters: Filters) => void; status?: boolean; children?: React.ReactNode;
}) {
  const update = (key: keyof Filters, value: string) => set({ ...filters, [key]: value });
  return <div className="filter-bar">
    <div className="field"><span>Equipment</span><EquipmentPicker value={filters.equipment_id ?? ""} onChange={(value) => update("equipment_id", value)} /></div>
    {status && <label className="field">Status
      <select className="control" value={filters.status ?? ""} onChange={(event) => update("status", event.target.value)}>
        <option value="">All statuses</option><option value="active">Active</option>
        <option value="offline">Offline</option><option value="archived">Archived</option>
      </select>
    </label>}
    <label className="field">From
      <input type="date" className="control" value={filters.from_date ?? ""} max={filters.to_date}
        onChange={(event) => update("from_date", event.target.value)} />
    </label>
    <label className="field">To
      <input type="date" className="control" value={filters.to_date ?? ""} min={filters.from_date}
        onChange={(event) => update("to_date", event.target.value)} />
    </label>
    {children}
    {Object.values(filters).some(Boolean) && <Button type="button" variant="ghost" onClick={() => set({})}>Clear</Button>}
  </div>;
}

export function Tabs({ links, active }: { links: [string, string][]; active: string }) {
  return <nav className="tabs" aria-label="Related pages">
    {links.map(([name, href]) => <Link key={href} aria-current={href === active ? "page" : undefined} href={href}>{name}</Link>)}
  </nav>;
}
