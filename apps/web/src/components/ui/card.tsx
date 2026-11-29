import type * as React from "react";
import { cn } from "../../lib/utils.ts";

function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(
        "rounded-xl bg-card text-card-foreground shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)]",
        className,
      )}
      {...props}
    />
  );
}

export { Card };
