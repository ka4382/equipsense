import { AuthForm } from "../auth-form";

export const metadata = { title: "Reset password" };

export default function AccessPage() {
  return <AuthForm mode="reset-password" />;
}
