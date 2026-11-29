import { Label as LabelPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        "font-bold text-label text-muted-foreground uppercase tracking-[0.08em] select-none",
        className,
      )}
      {...props}
    />
  );
}

export { Label };
