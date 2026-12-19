import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const button = cva("btn", {
  variants: {
    variant: { primary: "primary", outline: "outline", danger: "danger", ghost: "ghost", inverse: "inverse" },
    size: { normal: "", small: "compact-btn", large: "large-btn" },
  },
  defaultVariants: { variant: "primary", size: "normal" },
});

type ButtonProps = React.ComponentProps<"button"> & VariantProps<typeof button> & { asChild?: boolean };

export function Button({ variant, size, asChild, className, ...props }: ButtonProps) {
  const Control = asChild ? Slot : "button";
  return <Control className={cn(button({ variant, size }), className)} {...props} />;
}
