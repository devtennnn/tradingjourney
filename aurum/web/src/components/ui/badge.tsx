import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badge = cva("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", {
  variants: {
    tone: {
      ok: "bg-primary/10 text-primary",
      warn: "bg-warn/10 text-warn",
      bad: "bg-bear/10 text-bear",
      muted: "bg-white/5 text-secondary",
    },
  },
  defaultVariants: { tone: "muted" },
});

export function Badge({ className, tone, ...p }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>) {
  return <span className={cn(badge({ tone }), className)} {...p} />;
}
