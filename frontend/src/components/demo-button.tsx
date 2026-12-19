"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { send } from "@/lib/api";
import type { Session } from "@/lib/contracts";
import { Button } from "./ui/button";

export function DemoButton({ subtle = false }: { subtle?: boolean }) {
  const client = useQueryClient();
  const router = useRouter();
  const demo = useMutation({
    mutationFn: () => send<Session>("/auth/demo"),
    onSuccess: (session) => {
      client.clear();
      client.setQueryData(["session"], session);
      router.push("/dashboard");
    },
  });
  return <div className="demo-control">
    <Button type="button" size={subtle ? "normal" : "large"} variant={subtle ? "outline" : "primary"} disabled={demo.isPending} onClick={() => demo.mutate()}>
      Explore live demo {demo.isPending ? <LoaderCircle className="spin" /> : <ArrowRight />}
    </Button>
    {demo.error && <p role="alert">{demo.error.message}</p>}
  </div>;
}
