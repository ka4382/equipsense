import { AuthForm } from "../auth-form";

export const metadata = { title: "Forgot password" };

export default function AccessPage() {
  return <AuthForm mode="forgot-password" />;
}
