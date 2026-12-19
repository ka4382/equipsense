import { AlertList } from "@/components/alerts";

export const metadata = { title: "Notifications" };

export default function Notifications() {
  return <AlertList notifications />;
}
