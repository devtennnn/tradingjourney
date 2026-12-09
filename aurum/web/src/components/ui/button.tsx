import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const button = cva("inline-flex items-center justify-center rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 disabled:pointer-events-none", {
  variants: {
    variant: {
      primary: "bg-primary text-bg hover:bg-primary/90",
      ghost: "text-secondary hover:bg-white/5 hover:text-white",
      outline: "border border-line text-white hover:bg-white/5",
    },
    size: { md: "h-10 px-4", sm: "h-8 px-3 text-xs" },
  },
  defaultVariants: { variant: "primary", size: "md" },
});

export function Button({ className, variant, size, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button>) {
  return <button className={cn(button({ variant, size }), className)} {...p} />;
}
