import { AuthForm } from "../auth-form";

export const metadata = { title: "Create account" };

export default function AccessPage() {
  return <AuthForm mode="register" />;
}
