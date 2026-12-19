import { EquipmentEditor } from "../../equipment-form";

export const metadata = { title: "Edit equipment" };

export default async function EditEquipment({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EquipmentEditor id={id} />;
}
