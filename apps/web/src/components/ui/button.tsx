import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md border font-semibold text-[0.9375rem] transition-[transform,box-shadow,background-color] duration-[80ms] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:stroke-[1.75]",
  {
    variants: {
      variant: {
        default:
          "bg-pei border-transparent text-primary-foreground shadow-[0_3px_0_var(--pp-gold-press)] hover:brightness-105 active:translate-y-0.5 active:shadow-none",
        outline: "border-border bg-transparent text-foreground hover:bg-surface-raised",
        ghost: "border-transparent bg-transparent text-foreground hover:bg-surface-raised",
      },
      size: {
        default: "min-h-11 px-4 pointer-fine:min-h-10",
        icon: "size-11 pointer-fine:size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
