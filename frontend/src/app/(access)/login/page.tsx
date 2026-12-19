import { AuthForm } from "../auth-form";

export const metadata = { title: "Sign in" };

export default function AccessPage() {
  return <AuthForm mode="login" />;
}
