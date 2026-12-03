import { CircleCheck, Layers, Lightbulb, type LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PrintLoop } from "./print-loop.tsx";

type Area = "ideas" | "queue" | "printed";

const emptyIcons: Record<Area, LucideIcon> = {
  ideas: Lightbulb,
  queue: Layers,
  printed: CircleCheck,
};

// The content rises on every area switch; only the first view also staggers the sidebar.
const emptyStateDelay = { "--delay": 90 } as CSSProperties;

// Without children the area shows its empty state. An action sits next to the page title.
export function AreaPage({
  area,
  action,
  children,
}: {
  area: Area;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const EmptyIcon = emptyIcons[area];

  return (
    <main
      className="w-full max-w-[920px] px-4 lg:mx-auto lg:max-w-(--pp-page-width) pt-2 pb-[150px] lg:px-10 lg:pt-9 lg:pb-16"
      data-area={area}
    >
      <div className="mb-[22px] flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="m-0 font-bold font-display text-[34px] leading-[1.05] tracking-[-0.025em] motion-safe:animate-rise lg:text-[42px]">
          {t(`areas.${area}.title`)}
        </h1>
        {action === undefined ? null : <div className="motion-safe:animate-rise">{action}</div>}
      </div>
      {children === undefined ? (
        <div
          className="grid justify-items-center gap-2.5 rounded-xl border-[1.5px] border-line-strong border-dashed px-5 py-12 text-center motion-safe:animate-rise"
          style={emptyStateDelay}
          data-testid="empty-state"
        >
          {/* The empty queue shows the printer idling over an empty bed. */}
          {area === "queue" ? (
            <PrintLoop kind="idle" className="mb-1 w-[170px]" />
          ) : (
            <span className="grid size-14 place-items-center rounded-[18px] bg-accent-soft text-accent-text">
              <EmptyIcon className="size-[26px] stroke-2" aria-hidden="true" />
            </span>
          )}
          <h2 className="m-0 mt-1 font-bold font-display text-xl leading-tight">
            {t(`areas.${area}.emptyTitle`)}
          </h2>
          <p className="m-0 max-w-[36ch] text-ink-2">{t(`areas.${area}.empty`)}</p>
        </div>
      ) : (
        children
      )}
    </main>
  );
}
