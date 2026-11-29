import { Dialog as SheetPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

function Sheet(props: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetTrigger(props: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

// A bottom sheet on phones; from 720 px wide the same content is a centred dialog.
function SheetContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content>) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay
        data-slot="sheet-overlay"
        className="fixed inset-0 z-50 bg-[var(--pp-scrim)] duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0"
      />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 flex flex-col gap-4 rounded-t-[26px] bg-card px-5 pt-2.5 pb-[calc(20px+env(safe-area-inset-bottom))] text-card-foreground shadow-[var(--pp-shadow-pop),inset_0_1px_0_var(--pp-line-strong)] duration-[360ms] ease-pp data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom",
          "min-[720px]:inset-x-auto min-[720px]:top-1/2 min-[720px]:bottom-auto min-[720px]:left-1/2 min-[720px]:w-[420px] min-[720px]:-translate-x-1/2 min-[720px]:-translate-y-1/2 min-[720px]:rounded-[24px] min-[720px]:p-6 min-[720px]:duration-[280ms] min-[720px]:data-[state=closed]:slide-out-to-bottom-0 min-[720px]:data-[state=closed]:zoom-out-96 min-[720px]:data-[state=open]:slide-in-from-bottom-0 min-[720px]:data-[state=open]:zoom-in-96",
          className,
        )}
        {...props}
      >
        <span
          className="mx-auto mb-1 h-[5px] w-10 rounded-full bg-surface-3 min-[720px]:hidden"
          aria-hidden="true"
        />
        {children}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "m-0 font-bold font-display text-[21px] leading-tight tracking-[-0.01em]",
        className,
      )}
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("-mt-3 truncate text-[13px] text-ink-3", className)}
      {...props}
    />
  );
}

export { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger };
