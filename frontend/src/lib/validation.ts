import { z } from "zod";

export const nameSchema = z.string().trim().min(1, "Enter your name.").max(80, "Use at most 80 characters.");
const email = z.email("Use a valid email address.");
export const passwordSchema = z.string().min(12, "Use at least 12 characters.").max(128, "Use at most 128 characters.");

export const login = z.object({
  identifier: z.string().trim().min(1, "Enter an email or username."),
  password: z.string().min(1, "Enter your password."),
  remember: z.boolean(),
});

export const forgotPassword = z.object({ email });
export const passwordPair = z.object({
  password: passwordSchema,
  confirm_password: z.string().min(1, "Confirm your password."),
}).refine((data) => data.password === data.confirm_password, {
  path: ["confirm_password"], message: "The passwords do not match.",
});

export const registration = passwordPair.safeExtend({
  name: nameSchema,
  username: z.string().trim().regex(/^[a-zA-Z0-9_-]{3,40}$/, "Use 3–40 letters, digits, underscores or hyphens."),
  email,
});

export const changePassword = passwordPair.safeExtend({
  current_password: z.string().min(1, "Enter your current password."),
});

export function passwordFeedback(value: string) {
  if (value.length < 12) return "Use at least 12 characters.";
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^\da-zA-Z]/].filter((pattern) => pattern.test(value)).length;
  if (new Set(value).size < 5 || variety === 1) return "Weak · Try several unrelated words.";
  if (value.length < 16 && variety < 3) return "Fair · Add more length or variety.";
  return "Good length and variety. Keep this password unique.";
}
