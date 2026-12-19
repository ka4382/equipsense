"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Empty, Issue, Loading } from "@/components/ui/states";
import { Badge, Heading, Pager, Panel, Refresh, Table } from "@/components/workspace";
import type { Page, User } from "@/lib/contracts";
import { useRecord, useSession, useWrite } from "@/lib/session";

function Access({ user, close }: { user: User; close: () => void }) {
  const change = useWrite("Account access updated.", close);
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    change.mutate({ path: "/admin/users/" + user.id, method: "PATCH",
      body: { role: fields.get("role"), active: fields.get("active") === "true" } });
  }
  return <Modal title={"Manage " + user.username} description="Saving access changes signs this user out of every session."
    open close={close}>
    <form onSubmit={submit} className="stack">
      <label className="field">Role
        <select name="role" className="control" defaultValue={user.role}>
          <option value="viewer">Viewer</option><option value="engineer">Engineer</option><option value="admin">Administrator</option>
        </select>
      </label>
      <label className="field">Account status
        <select name="active" className="control" defaultValue={String(user.active)}>
          <option value="true">Active</option><option value="false">Deactivated</option>
        </select>
      </label>
      {change.error && <Issue error={change.error} />}
      <div className="actions justify-end">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <Button type="submit" disabled={change.isPending}>{change.isPending ? "Saving…" : "Save access"}</Button>
      </div>
    </form>
  </Modal>;
}

export default function Users() {
  const { user } = useSession();
  const [selected, setSelected] = useState<User>();
  const [offset, setOffset] = useState(0);
  const list = useRecord<Page<User>>("/admin/users", { offset, limit: 12 });
  return <>
    <Heading title="User management" subtitle="New accounts start as viewers. You cannot change your own access.">
      <Refresh busy={list.isFetching} onClick={list.refetch} />
    </Heading>
    <Panel title="Workspace accounts">
      {list.error ? <Issue error={list.error} retry={list.refetch} /> : !list.data ? <Loading /> :
        !list.data.total ? <Empty>No user records.</Empty> : <>
          <Table label="User accounts" columns={["Name", "Username", "Email", "Role", "Status", "Access"]}>
            {list.data.items.map((entry) => <tr key={entry.id}>
              <td className="wrap-cell">{entry.name}</td><td>{entry.username}</td><td className="wrap-cell">{entry.email}</td>
              <td className="capitalize">{entry.role}</td><td><Badge value={entry.active ? "active" : "Deactivated"} /></td>
              <td>{entry.id === user.id ? "Your account" :
                <Button type="button" variant="outline" size="small" onClick={() => setSelected(entry)}>Manage access</Button>}</td>
            </tr>)}
          </Table>
          <Pager offset={offset} limit={12} total={list.data.total} onChange={setOffset} />
        </>}
    </Panel>
    <Panel title="Permissions">
      <Table label="Role permissions" columns={["Workflow", "Viewer", "Engineer", "Administrator"]}>
        <tr><td>Read records and export reports</td><td>Yes</td><td>Yes</td><td>Yes</td></tr>
        <tr><td>Readings, predictions and simulation</td><td>View only</td><td>Manage</td><td>Manage</td></tr>
        <tr><td>Alerts, diagnostics and orders</td><td>View only</td><td>Manage</td><td>Manage</td></tr>
        <tr><td>Equipment and thresholds</td><td>View only</td><td>View only</td><td>Manage</td></tr>
        <tr><td>Users and audit logs</td><td>No</td><td>No</td><td>Yes</td></tr>
      </Table>
    </Panel>
    {selected && <Access user={selected} close={() => setSelected(undefined)} />}
  </>;
}
