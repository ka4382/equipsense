"use client";

import { Restricted } from "@/components/workspace";
import { useSession } from "@/lib/session";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { admin } = useSession();
  if (!admin) return <Restricted>User management and audit history require administrator access.</Restricted>;
  return children;
}
