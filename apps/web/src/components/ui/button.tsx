import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap border border-transparent font-[650] transition-[transform,background-color,box-shadow,filter,color] duration-150 ease-pp active:scale-96 active:duration-[140ms] disabled:pointer-events-none disabled:opacity-35 [&_svg]:pointer-events-none [&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:stroke-2",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[0_6px_20px_-6px_color-mix(in_srgb,var(--pp-accent)_55%,transparent)] hover:brightness-106",
        secondary: "bg-surface-2 text-foreground hover:bg-surface-3",
        destructive:
          "bg-danger-soft text-destructive hover:bg-[color-mix(in_srgb,var(--pp-danger)_20%,transparent)]",
        ghost: "bg-transparent text-ink-2 hover:bg-surface-2 hover:text-foreground",
        // For actions repeated on every row, so one yellow primary button per screen stays possible.
        tint: "bg-accent-soft text-accent-text hover:bg-[color-mix(in_srgb,var(--pp-accent)_22%,transparent)]",
      },
      size: {
        default: "h-[42px] rounded-md px-4 text-[14.5px] pointer-coarse:h-11",
        sm: "h-9 rounded-md px-3 text-[13.5px] pointer-coarse:h-11 [&_svg]:size-4",
        lg: "h-[50px] rounded-lg px-[22px] text-[15.5px]",
        icon: "size-[38px] rounded-sm pointer-coarse:size-11",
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
