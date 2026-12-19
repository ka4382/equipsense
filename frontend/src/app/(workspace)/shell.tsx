"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import type { LucideIcon } from "lucide-react";
import {
  Activity, Bell, BookOpen, Boxes, ChartNoAxesCombined, ChevronDown, ChevronsLeft, ChevronsRight,
  ClipboardList, CalendarDays, FileChartColumn, Gauge, History, LayoutDashboard, LogOut, Menu as MenuIcon,
  ScanSearch, Search, Settings, ShieldCheck, Siren, UserRound, Users, X,
} from "lucide-react";
import { ThemeToggle } from "@/components/providers";
import { Brand } from "@/components/ui/brand";
import { Modal } from "@/components/ui/dialog";
import { Empty, Issue, Loading } from "@/components/ui/states";
import type { Equipment, Page, Summary } from "@/lib/contracts";
import { useSession, useRecord, useSignOut } from "@/lib/session";
import { cn } from "@/lib/utils";

type NavItem = [string, string, LucideIcon];
const workspace: NavItem[] = [
  ["Dashboard", "/dashboard", LayoutDashboard],
  ["Equipment", "/equipment", Boxes],
  ["Monitoring", "/monitoring", Activity],
  ["Predictions", "/predictions", Gauge],
];
const service: NavItem[] = [
  ["Maintenance", "/maintenance", CalendarDays],
  ["Work orders", "/work-orders", ClipboardList],
  ["Troubleshooting", "/troubleshooting", ScanSearch],
  ["Alerts", "/alerts", Siren],
];
const insight: NavItem[] = [
  ["Analytics", "/analytics", ChartNoAxesCombined],
  ["Reports", "/reports", FileChartColumn],
];
const administration: NavItem[] = [
  ["Users", "/admin/users", Users],
  ["Audit logs", "/admin/audit-logs", History],
];
const utility: NavItem[] = [
  ["Settings", "/settings", Settings],
  ["Documentation", "/docs", BookOpen],
];

function Sidebar({ compact, toggle, close }: { compact: boolean; toggle?: () => void; close?: () => void }) {
  const path = usePathname();
  const { admin } = useSession();
  const groups: [string, NavItem[]][] = [
    ["Workspace", workspace], ["Service", service], ["Insights", insight],
  ];
  if (admin) groups.push(["Administration", administration]);

  const links = (items: NavItem[]) => items.map(([label, href, Icon]) => {
    const active = path === href || path.startsWith(href + "/");
    return <Link key={href} href={href} onClick={close} title={compact ? label : undefined}
      aria-label={label} aria-current={active ? "page" : undefined} prefetch={false}>
      <Icon />{!compact && label}
    </Link>;
  });

  return <>
    <div className="side-brand">
      <Brand compact={compact} />
      {close && <Dialog.Close className="icon-btn" aria-label="Close navigation"><X /></Dialog.Close>}
    </div>
    <nav aria-label="Workspace">
      {groups.map(([title, items]) => <div className="nav-group" key={title}>
        {!compact && <span>{title}</span>}{links(items)}
      </div>)}
      <div className="nav-group utilities">
        {links(utility)}
        {toggle && <button type="button" onClick={toggle} aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
          title={compact ? "Expand sidebar" : undefined}>
          {compact ? <ChevronsRight /> : <><ChevronsLeft />Collapse sidebar</>}
        </button>}
      </div>
    </nav>
  </>;
}

function MobileNavigation() {
  const [open, setOpen] = useState(false);
  return <Dialog.Root open={open} onOpenChange={setOpen}>
    <Dialog.Trigger aria-label="Open navigation" className="icon-btn workspace-trigger"><MenuIcon /></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="backdrop" />
      <Dialog.Content aria-describedby={undefined} className="side mobile-side">
        <Dialog.Title className="sr-only">Navigation</Dialog.Title>
        <Sidebar compact={false} close={() => setOpen(false)} />
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

function EquipmentSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const result = useRecord<Page<Equipment>>("/equipment", { q: term, limit: 7 }, { enabled: open });
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 240);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    function hotkey(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        setOpen(true);
      }
    }
    document.addEventListener("keydown", hotkey);
    return () => document.removeEventListener("keydown", hotkey);
  }, []);

  return <>
    <button className="quick-search" aria-label="Search equipment" type="button" onClick={() => setOpen(true)}>
      <Search /><span>Search equipment</span><kbd>Ctrl K</kbd>
    </button>
    <Modal title="Find equipment" description="Search by equipment name or identifier." open={open} close={() => setOpen(false)}>
      <input className="control" aria-label="Equipment name or ID" placeholder="Name or ID" value={query}
        onChange={(event) => setQuery(event.target.value)} />
      {result.error ? <Issue error={result.error} retry={result.refetch} /> :
        !result.data ? <Loading /> : !result.data.total ? <Empty>No matching equipment.</Empty> :
        <div className="match-list">{result.data.items.map((equipment) =>
          <Link href={"/equipment/" + equipment.id} key={equipment.id} onClick={() => setOpen(false)}>
            <span>{equipment.name}</span><span className="mono">{equipment.id}</span>
          </Link>
        )}</div>}
    </Modal>
  </>;
}

function UserMenu() {
  const { user, demo } = useSession();
  const signOut = useSignOut();
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  return <Menu.Root>
    <Menu.Trigger aria-label="User menu" className="user-trigger">
      <span className="avatar">{initials || "ES"}</span>
      <span className="identity"><strong>{user.name}</strong><span>{demo ? "Read-only demo" : user.role}</span></span>
      <ChevronDown />
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content className="user-menu" sideOffset={10} align="end">
        <Menu.Label>{user.name}</Menu.Label>
        <Menu.Item asChild><Link href="/profile"><UserRound />Profile</Link></Menu.Item>
        <Menu.Item asChild><Link href="/settings"><Settings />Settings</Link></Menu.Item>
        <Menu.Item asChild><Link href="/"><BookOpen />Product home</Link></Menu.Item>
        <Menu.Separator />
        <Menu.Item disabled={signOut.isPending} onSelect={() => signOut.mutate()}><LogOut />Sign out</Menu.Item>
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>;
}

export function Shell({ children }: { children: React.ReactNode }) {
  const [compact, setCompact] = useState(false);
  const { demo } = useSession();
  const summary = useRecord<Summary>("/dashboard/summary", {}, { refetchInterval: 20_000 });
  return <div className={cn("workspace", compact && "compact")}>
    <aside className="side desktop-side"><Sidebar compact={compact} toggle={() => setCompact(!compact)} /></aside>
    <div className="workspace-body">
      <header className="topbar">
        <MobileNavigation />
        <EquipmentSearch />
        <div className="top-tools">
          {demo && <span className="demo-chip"><ShieldCheck />Read-only demo</span>}
          <ThemeToggle />
          <Link href="/notifications" className="icon-btn relative" title="Notifications" aria-label="Notifications">
            <Bell />{summary.data && summary.data.active_alerts > 0 && <span className="notification-dot" />}
          </Link>
          <UserMenu />
        </div>
      </header>
      <main id="main" className="workspace-main">{children}</main>
    </div>
  </div>;
}
