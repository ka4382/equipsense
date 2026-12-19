"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Issue } from "@/components/ui/states";
import { Heading, Panel } from "@/components/workspace";
import type { Session, User } from "@/lib/contracts";
import { useSession, useWrite } from "@/lib/session";

export default function Profile() {
  const { user, demo } = useSession();
  const client = useQueryClient();
  const change = useWrite<User>("Profile updated.", (updated) => {
    client.setQueryData<Session>(["session"], (current) => current ? { ...current, user: updated } : current);
  });

  return <>
    <Heading title="Profile" subtitle="Your identity in the EquipSense workspace." />
    <div className="split-grid">
      <Panel title="Account details">
        <form className="stack panel-body" onSubmit={(event) => {
          event.preventDefault();
          const name = String(new FormData(event.currentTarget).get("name")).trim();
          change.mutate({ path: "/auth/profile", method: "PATCH", body: { name } });
        }}>
          <label className="field">Full name
            <input className="control" name="name" autoComplete="name" defaultValue={user.name} required maxLength={80} readOnly={demo} />
          </label>
          <dl className="details">
            <div><dt>Username</dt><dd>{user.username}</dd></div>
            <div><dt>Role</dt><dd className="capitalize">{user.role}</dd></div>
            <div className="full"><dt>Email</dt><dd>{user.email}</dd></div>
          </dl>
          {change.error && <Issue error={change.error} />}
          {!demo && <div><Button type="submit" disabled={change.isPending}>{change.isPending ? "Saving…" : "Save profile"}</Button></div>}
        </form>
      </Panel>
      <Panel title="Access">
        <div className="panel-body stack">
          <p className="subtle">{demo ? "This isolated demonstration is read-only." :
            "Contact an administrator if you need to change your role. Only your display name is editable here."}</p>
          <Link href="/settings" className="text-link">{demo ? "Appearance settings" : "Password and appearance settings"}</Link>
        </div>
      </Panel>
    </div>
  </>;
}
