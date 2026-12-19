"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowRight, CircleCheck } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { DemoButton } from "@/components/demo-button";
import { Button } from "@/components/ui/button";
import { Issue } from "@/components/ui/states";
import { Password } from "@/components/ui/password";
import { send } from "@/lib/api";
import type { Session } from "@/lib/contracts";
import { safeDestination } from "@/lib/utils";
import { forgotPassword, login, passwordPair, registration } from "@/lib/validation";

type Mode = "login" | "register" | "forgot-password" | "reset-password";

const copy = {
  login: ["Sign in", "Enter your EquipSense account details."],
  register: ["Create account", "Start with viewer access. An administrator can change your role."],
  "forgot-password": ["Forgot password?", "Enter your email to request a single-use reset link."],
  "reset-password": ["Reset password", "Choose a new, unique password for your account."],
};

export function AuthForm({ mode }: { mode: Mode }) {
  const [title, description] = copy[mode];
  return <section className="access-card">
    <h2>{title}</h2>
    <p className="subtle">{description}</p>
    {mode === "login" && <SignIn />}
    {mode === "register" && <SignUp />}
    {mode === "forgot-password" && <Forgot />}
    {mode === "reset-password" && <Reset />}
    <p className="access-footer">
      {mode === "login" ? <>New to EquipSense? <Link className="text-link" href="/register">Create account</Link></> :
        <Link className="text-link" href="/login">Back to sign in</Link>}
    </p>
  </section>;
}

function Submit({ pending, label, error }: { pending: boolean; label: string; error?: string }) {
  return <>
    {error && <Issue error={new Error(error)} />}
    <Button type="submit" className="w-full" disabled={pending} size="large">
      {pending ? "Working…" : label} <ArrowRight />
    </Button>
  </>;
}

function SignIn() {
  const router = useRouter();
  const params = useSearchParams();
  const client = useQueryClient();
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } =
    useForm<z.infer<typeof login>>({ resolver: zodResolver(login), defaultValues: { remember: false } });

  const submit = handleSubmit(async (input) => {
    try {
      const session = await send<Session>("/auth/login", input);
      client.clear();
      client.setQueryData(["session"], session);
      router.replace(safeDestination(params.get("next")));
    } catch (cause) {
      setError("root", { message: (cause as Error).message });
    }
  });
  return <>
    <form onSubmit={submit} noValidate>
      <label className="field">Email or username
        <input className="control" autoComplete="username" autoCapitalize="none" spellCheck={false}
          {...register("identifier")} aria-invalid={!!errors.identifier} />
        {errors.identifier && <span className="field-error">{errors.identifier.message}</span>}
      </label>
      <Password label="Password" current field={register("password")} error={errors.password?.message} />
      <div className="actions spread">
        <label className="check-label"><input type="checkbox" {...register("remember")} /> Remember me</label>
        <Link className="text-link" href="/forgot-password">Forgot password?</Link>
      </div>
      <Submit pending={isSubmitting} label="Sign in" error={errors.root?.message} />
    </form>
    <div className="access-or">or</div>
    <DemoButton subtle />
  </>;
}

function SignUp() {
  const router = useRouter();
  const { register, handleSubmit, control, setError, formState: { errors, isSubmitting } } =
    useForm<z.infer<typeof registration>>({ resolver: zodResolver(registration) });
  const password = useWatch({ control, name: "password", defaultValue: "" });
  const submit = handleSubmit(async (input) => {
    try {
      await send("/auth/register", input);
      toast.success("Account created. Sign in to continue.");
      router.replace("/login");
    } catch (cause) {
      setError("root", { message: (cause as Error).message });
    }
  });

  return <form onSubmit={submit} noValidate>
    {([["name", "Full name", "name"], ["username", "Username", "username"], ["email", "Email", "email"]] as const)
      .map(([name, label, auto]) => <label key={name} className="field">{label}
        <input type={name === "email" ? "email" : "text"} className="control" autoComplete={auto} {...register(name)} aria-invalid={!!errors[name]} />
        {errors[name] && <span className="field-error">{errors[name].message}</span>}
      </label>)}
    <Password label="Password" field={register("password")} feedback={password} error={errors.password?.message} />
    <Password label="Confirm password" field={register("confirm_password")} error={errors.confirm_password?.message} />
    <Submit pending={isSubmitting} label="Create account" error={errors.root?.message} />
  </form>;
}

function Forgot() {
  const [requested, setRequested] = useState(false);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } =
    useForm<z.infer<typeof forgotPassword>>({ resolver: zodResolver(forgotPassword) });
  const submit = handleSubmit(async (input) => {
    try {
      await send("/auth/forgot-password", input);
      setRequested(true);
    } catch (cause) {
      setError("root", { message: (cause as Error).message });
    }
  });
  if (requested) return <div className="notice success mt-5" role="status">
    <CircleCheck /> If an account exists, a reset link will be available in the configured mailbox or private local outbox.
  </div>;
  return <form onSubmit={submit} noValidate>
    <label className="field">Email
      <input className="control" type="email" autoComplete="email" {...register("email")} aria-invalid={!!errors.email} />
      {errors.email && <span className="field-error">{errors.email.message}</span>}
    </label>
    <Submit pending={isSubmitting} label="Request reset" error={errors.root?.message} />
  </form>;
}

function Reset() {
  const router = useRouter();
  const client = useQueryClient();
  const { register, handleSubmit, control, setError, formState: { errors, isSubmitting } } =
    useForm<z.infer<typeof passwordPair>>({ resolver: zodResolver(passwordPair) });
  const password = useWatch({ control, name: "password", defaultValue: "" });
  const submit = handleSubmit(async (input) => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (!token) {
      setError("root", { message: "Open the complete link from the reset message." });
      return;
    }
    try {
      await send("/auth/reset-password", { ...input, token });
      client.clear();
      toast.success("Password updated. Sign in again.");
      router.replace("/login");
    } catch (cause) {
      setError("root", { message: (cause as Error).message });
    }
  });

  return <form onSubmit={submit} noValidate>
    <Password label="New password" field={register("password")} feedback={password} error={errors.password?.message} />
    <Password label="Confirm password" field={register("confirm_password")} error={errors.confirm_password?.message} />
    <Submit pending={isSubmitting} label="Reset password" error={errors.root?.message} />
  </form>;
}
