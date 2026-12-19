"use client";

import { useState, useSyncExternalStore } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Moon, Sun } from "lucide-react";
import { Toaster } from "sonner";
import { ApiError } from "@/lib/api";

function subscribeTheme(listener: () => void) {
  window.addEventListener("equipsense-theme", listener);
  return () => window.removeEventListener("equipsense-theme", listener);
}

function useDark() {
  return useSyncExternalStore(subscribeTheme, () => document.documentElement.dataset.theme === "dark", () => false);
}

export function ThemeToggle({ text = false }: { text?: boolean }) {
  const dark = useDark();
  const caption = "Switch to " + (dark ? "light" : "dark") + " theme";
  function toggle() {
    const theme = dark ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("equipsense-theme", theme); } catch { /* Session-only theme. */ }
    window.dispatchEvent(new Event("equipsense-theme"));
  }
  return <button type="button" className={text ? "btn outline" : "icon-btn"} aria-label={caption} title={caption} onClick={toggle}>
    {dark ? <Sun /> : <Moon />}{text && caption}
  </button>;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const dark = useDark();
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        retry: (attempt, error) => error instanceof ApiError && error.status >= 500 && attempt < 1,
        refetchOnWindowFocus: true,
      },
      mutations: { retry: false },
    },
  }));
  return (
    <QueryClientProvider client={client}>
      {children}
      <Toaster theme={dark ? "dark" : "light"} position="bottom-right" closeButton />
    </QueryClientProvider>
  );
}
