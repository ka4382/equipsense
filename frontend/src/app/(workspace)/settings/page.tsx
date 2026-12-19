"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import { ThemeToggle } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { Password } from "@/components/ui/password";
import { Issue, Loading } from "@/components/ui/states";
import { Heading, Panel } from "@/components/workspace";
import type { Settings } from "@/lib/contracts";
import { useRecord, useSession, useWrite } from "@/lib/session";
import { changePassword } from "@/lib/validation";
import { send } from "@/lib/api";
import { score } from "@/lib/format";

function PasswordForm() {
  const { csrf } = useSession();
  const client = useQueryClient();
  const router = useRouter();
  const { register, control, handleSubmit, setError, formState: { errors, isSubmitting } } =
    useForm<z.infer<typeof changePassword>>({ resolver: zodResolver(changePassword) });
  const value = useWatch({ control, name: "password", defaultValue: "" });

  const submit = handleSubmit(async (body) => {
    try {
      await send("/auth/change-password", body, csrf);
      client.clear();
      toast.success("Password changed. Sign in again.");
      router.replace("/login");
    } catch (error) {
      setError("root", { message: (error as Error).message });
    }
  });

  return <Panel title="Change password" note="Changing your password ends all active sessions.">
    <form onSubmit={submit} noValidate className="panel-body stack">
      <Password label="Current password" current field={register("current_password")} error={errors.current_password?.message} />
      <Password label="New password" field={register("password")} feedback={value} error={errors.password?.message} />
      <Password label="Confirm password" field={register("confirm_password")} error={errors.confirm_password?.message} />
      {errors.root && <Issue error={new Error(errors.root.message)} />}
      <div><Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Saving…" : "Change password"}</Button></div>
    </form>
  </Panel>;
}

function RiskSettings() {
  const { admin } = useSession();
  const thresholds = useRecord<Settings>("/settings");
  const save = useWrite<Settings>("Risk bands updated.");
  if (thresholds.error) return <Issue error={thresholds.error} retry={thresholds.refetch} />;
  if (!thresholds.data) return <Loading label="Loading thresholds" />;
  const policy = thresholds.data;

  return <Panel title="Risk bands" note="Workspace settings apply to new predictions. Previously recorded scores and risk categories stay unchanged.">
    <form key={JSON.stringify(policy)} className="panel-body stack" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      save.mutate({ path: "/settings", method: "PUT", body: {
        review_threshold: Number(fields.get("review")), alert_threshold: Number(fields.get("alert")),
      } });
    }}>
      <div className="fields">
        <label className="field">Review threshold
          <input className="control" name="review" type="number" min={0} max={1} step="any" required
            defaultValue={policy.review_threshold} readOnly={!admin} />
        </label>
        <label className="field">Elevated threshold
          <input className="control" name="alert" type="number" min={0} max={1} step="any" required
            defaultValue={policy.alert_threshold} readOnly={!admin} />
        </label>
      </div>
      <p className="subtle">Both values must be between 0 and 1. Review starts at the lower value. Elevated scores trigger an alert at the higher value.</p>
      <p className="notice">The classifier uses its own validation threshold of {score(policy.threshold)}.</p>
      {save.error && <Issue error={save.error} />}
      {admin && <div><Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save thresholds"}</Button></div>}
    </form>
  </Panel>;
}

export default function SettingsPage() {
  const { demo } = useSession();
  return <>
    <Heading title="Settings" subtitle="Manage your preferences and review the workspace policy." />
    <div className="split-grid">
      <div className="stack">
        <Panel title="Appearance" note="This choice is saved in your browser.">
          <div className="panel-body"><ThemeToggle text /></div>
        </Panel>
        {!demo && <PasswordForm />}
      </div>
      <RiskSettings />
    </div>
  </>;
}
