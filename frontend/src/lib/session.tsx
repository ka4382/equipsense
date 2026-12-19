"use client";

import { createContext, useContext, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ApiError, get, send } from "./api";
import type { Session } from "./contracts";
import { Issue, Loading } from "@/components/ui/states";

const Context = createContext<Session | null>(null);

export function SessionGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const client = useQueryClient();
  const session = useQuery({
    queryKey: ["session"],
    queryFn: ({ signal }) => get<Session>("/auth/me", {}, signal),
    refetchInterval: 45_000,
    retry: false,
  });
  const expired = session.error instanceof ApiError && session.error.status === 401;
  useEffect(() => {
    if (expired) {
      client.removeQueries({ queryKey: ["workspace"] });
      const next = window.location.pathname + window.location.search;
      router.replace("/login?next=" + encodeURIComponent(next));
    }
  }, [expired, client, router]);

  if (session.error && !expired) return <main className="page-wrap py-10" id="main">
    <h1 className="mb-4">Connection interrupted</h1>
    <Issue error={session.error} retry={session.refetch} />
  </main>;
  if (expired || !session.data) return <main id="main"><Loading label="Checking access" /></main>;
  return <Context.Provider key={session.data.user.id} value={session.data}>{children}</Context.Provider>;
}

export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error("A signed-in session is required.");
  return {
    ...value,
    admin: value.user.role === "admin",
    canWrite: ["admin", "engineer"].includes(value.user.role),
    demo: value.user.role === "demo",
  };
}

export function useRecord<T>(
  path: string,
  params: Record<string, string | number | boolean | null | undefined> = {},
  options: { enabled?: boolean; refetchInterval?: number; staleTime?: number } = {},
) {
  const { user } = useSession();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["workspace", user.id, user.role, path, params],
    queryFn: ({ signal }) => get<T>(path, params, signal),
    ...options,
  });
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) {
      void client.invalidateQueries({ queryKey: ["session"] });
    }
  }, [query.error, client]);
  return query;
}

type Write = { path: string; body?: unknown; method?: "POST" | "PATCH" | "PUT" };
export function useWrite<T = void>(message: string, onSuccess?: (result: T) => void) {
  const { csrf } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body, method }: Write) => send<T>(path, body, csrf, method),
    onSuccess: (result) => {
      void client.invalidateQueries({ queryKey: ["workspace"] });
      if (message) toast.success(message);
      onSuccess?.(result);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) {
        void client.invalidateQueries({ queryKey: ["session"] });
      }
    },
  });
}

export function useSignOut() {
  const { csrf } = useSession();
  const client = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: () => send("/auth/logout", {}, csrf),
    onSuccess: () => {
      client.clear();
      router.replace("/login");
    },
    onError: (error) => toast.error(error.message),
  });
}
