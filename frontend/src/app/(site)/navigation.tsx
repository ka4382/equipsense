"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { ThemeToggle } from "@/components/providers";
import { Brand } from "@/components/ui/brand";
import { Button } from "@/components/ui/button";

const pages = [
  ["Features", "/features"],
  ["How it works", "/how-it-works"],
  ["Model performance", "/model-performance"],
  ["About", "/about"],
  ["Docs", "/docs"],
];

function Links() {
  const path = usePathname();
  return <>{pages.map(([label, href]) =>
    <Link href={href} key={href} aria-current={path === href ? "page" : undefined}>{label}</Link>
  )}</>;
}

export function Navigation() {
  const path = usePathname();
  return <header className="site-header">
    <div className="page-wrap row spread">
      <Brand />
      <nav className="site-links" aria-label="Main"><Links /></nav>
      <div className="row">
        <ThemeToggle />
        <Link href="/login" className="login-link">Sign in</Link>
        <Button asChild className="header-register"><Link href="/register">Get started</Link></Button>
        <Dialog.Root key={path}>
          <Dialog.Trigger className="site-trigger icon-btn" aria-label="Open navigation"><Menu /></Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="backdrop" />
            <Dialog.Content className="site-menu" aria-describedby={undefined}>
              <div className="row spread">
                <Dialog.Title>Navigation</Dialog.Title>
                <Dialog.Close className="icon-btn" aria-label="Close navigation"><X /></Dialog.Close>
              </div>
              <nav aria-label="Mobile main">
                <Dialog.Close asChild><Link href="/">Home</Link></Dialog.Close>
                {pages.map(([label, href]) => <Dialog.Close asChild key={href}><Link href={href}>{label}</Link></Dialog.Close>)}
                <Link href="/login">Sign in</Link>
              </nav>
              <Button asChild><Link href="/register">Get started</Link></Button>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
    </div>
  </header>;
}
