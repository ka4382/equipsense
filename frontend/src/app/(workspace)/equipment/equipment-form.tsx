"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Issue, Loading } from "@/components/ui/states";
import { Heading, Panel, Restricted } from "@/components/workspace";
import type { Equipment } from "@/lib/contracts";
import { today } from "@/lib/format";
import { useRecord, useSession, useWrite } from "@/lib/session";

const labels = [
  ["id", "Equipment ID"], ["name", "Name"], ["model", "Model"], ["location", "Location"],
] as const;

export function EquipmentEditor({ id }: { id?: string }) {
  const { admin } = useSession();
  const record = useRecord<Equipment>("/equipment/" + id, {}, { enabled: !!id && admin });
  if (!admin) return <Restricted>Only an administrator can register or edit equipment.</Restricted>;
  if (id && record.error) return <Issue error={record.error} retry={record.refetch} />;
  if (id && !record.data) return <Loading label="Loading equipment" />;
  if (record.data?.status === "archived") return <Restricted>Archived equipment is read-only.</Restricted>;
  return <EquipmentForm item={id ? record.data : undefined} />;
}

function EquipmentForm({ item }: { item?: Equipment }) {
  const router = useRouter();
  const [commissioned, setCommissioned] = useState(item?.commissioned_on || today());
  const back = item ? "/equipment/" + item.id : "/equipment";
  const save = useWrite<Equipment>(item ? "Equipment updated." : "Equipment registered.", (result) => {
    router.push("/equipment/" + result.id);
  });
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const body = {
      ...Object.fromEntries(fields),
      interval_days: Number(fields.get("interval_days")),
      last_inspection: fields.get("last_inspection") || null,
    };
    save.mutate({ path: item ? back : "/equipment", method: item ? "PUT" : "POST", body });
  }

  return <>
    <Heading title={item ? "Edit equipment" : "Add equipment"} back={[item?.name ?? "Equipment", back]}
      subtitle="Equipment ID and product type link each reading to its machine." />
    <form onSubmit={submit} className="stack max-w-4xl">
      <Panel title="Equipment details">
        <div className="panel-body fields">
          {labels.map(([name, label]) => <label className="field" key={name}>{label}
            <input name={name} className="control" required readOnly={name === "id" && !!item}
              defaultValue={item?.[name]} maxLength={name === "id" ? 40 : 120} aria-label={label}
              pattern={name === "id" ? "(?![nN][eE][wW]$)[a-zA-Z0-9_\\-]{1,40}" : ".*\\S.*"} />
            {name === "id" && <small>Use letters, digits, hyphens or underscores. The ID stays fixed and “new” is reserved.</small>}
          </label>)}
          <label className="field">Product type
            <select name="product_type" className="control" defaultValue={item?.product_type ?? "L"}>
              <option value="L">L</option><option value="M">M</option><option value="H">H</option>
            </select>
          </label>
          <label className="field">Status
            <select name="status" className="control" defaultValue={item?.status ?? "active"}>
              <option value="active">Active</option><option value="offline">Offline</option>
            </select>
          </label>
        </div>
      </Panel>
      <Panel title="Inspection schedule" note="Dates use UTC. Leave the last inspection blank for a new machine.">
        <div className="panel-body fields">
          <label className="field">Commissioning date
            <input name="commissioned_on" type="date" className="control" max={today()} required value={commissioned}
              onChange={(event) => setCommissioned(event.target.value)} />
          </label>
          <label className="field">Last inspection
            <input name="last_inspection" type="date" className="control" min={commissioned} max={today()}
              defaultValue={item?.last_inspection ?? ""} />
          </label>
          <label className="field">Maintenance interval (days)
            <input name="interval_days" type="number" className="control" min={1} max={3650} step={1}
              defaultValue={item?.interval_days ?? 60} required />
          </label>
          <label className="field full">Notes
            <textarea name="notes" className="control" rows={3} maxLength={2000} defaultValue={item?.notes} />
          </label>
        </div>
      </Panel>
      {save.error && <Issue error={save.error} />}
      <div className="actions justify-end">
        <Button variant="outline" asChild><Link href={back}>Cancel</Link></Button>
        <Button disabled={save.isPending} type="submit"><Save />{save.isPending ? "Saving…" : item ? "Save changes" : "Add equipment"}</Button>
      </div>
    </form>
  </>;
}
