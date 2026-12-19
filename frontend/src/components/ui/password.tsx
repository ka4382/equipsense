"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { UseFormRegisterReturn } from "react-hook-form";
import { passwordFeedback } from "@/lib/validation";

export function Password({ field, label, error, feedback, current }: {
  field: UseFormRegisterReturn;
  label: string;
  error?: string;
  feedback?: string;
  current?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const id = field.name;
  const help = error || (feedback !== undefined ? passwordFeedback(feedback) : undefined);
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="relative">
      <input id={id} type={visible ? "text" : "password"} className="control" autoComplete={current ? "current-password" : "new-password"}
        aria-invalid={!!error} aria-describedby={help ? id + "-help" : undefined} {...field} style={{ paddingRight: 42 }} />
      <button type="button" className="icon-btn absolute top-1/2 right-0.5 -translate-y-1/2"
        aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff /> : <Eye />}
      </button>
    </div>
    {help && <span className={error ? "field-error" : "micro"} id={id + "-help"}>{help}</span>}
  </div>;
}
