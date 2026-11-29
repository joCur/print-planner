import { StickyNote } from "lucide-react";
import { cn } from "./lib/utils.ts";

const lineLimits = {
  one: "truncate",
  two: "line-clamp-2",
  all: "whitespace-pre-line",
};

// A note as lists show it. Rows limit it to a line or two, so a long note never widens them; words
// longer than the row break instead.
export function NoteLine({
  note,
  lines,
  className,
  testId,
}: {
  note: string;
  lines: keyof typeof lineLimits;
  className?: string;
  testId: string;
}) {
  return (
    <span
      className={cn("flex min-w-0 items-start gap-1.5 text-[13px] text-ink-2", className)}
      data-testid={testId}
    >
      <StickyNote className="mt-[3px] size-3.5 flex-none text-ink-3" aria-hidden="true" />
      <span className={cn("min-w-0 [overflow-wrap:anywhere]", lineLimits[lines])}>{note}</span>
    </span>
  );
}
