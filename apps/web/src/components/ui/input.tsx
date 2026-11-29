import type * as React from "react";
import { cn } from "../../lib/utils.ts";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-[46px] w-full min-w-0 rounded-md border border-input bg-surface-2 px-3.5 text-base text-foreground transition-[border-color,box-shadow,background-color] duration-200 ease-pp placeholder:text-ink-3 focus:border-[color-mix(in_srgb,var(--pp-accent)_75%,transparent)] focus:bg-card focus:shadow-[0_0_0_4px_var(--pp-accent-soft)] focus:outline-none aria-invalid:border-destructive aria-invalid:shadow-[0_0_0_4px_var(--pp-danger-soft)] disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
