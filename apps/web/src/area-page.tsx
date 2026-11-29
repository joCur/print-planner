import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

type Area = "ideas" | "queue" | "printed";

// The print-in plays on the first visit of each area per page load, not on every route change.
const areasShown = new Set<Area>();

export function AreaPage({ area }: { area: Area }) {
  const { t } = useTranslation();
  const [animate] = useState(() => !areasShown.has(area));

  useEffect(() => {
    areasShown.add(area);
  }, [area]);

  return (
    <main
      className="w-full max-w-[880px] px-4 pt-6 pb-36 lg:px-12 lg:pt-10 lg:pb-16"
      data-area={area}
    >
      <div className="relative mb-5 border-b pb-3.5">
        <h1
          className={`m-0 font-display font-extrabold text-display-lg uppercase tracking-[0.02em] lg:text-[2.75rem] ${animate ? "motion-safe:animate-rise" : ""}`}
        >
          {t(`areas.${area}.title`)}
        </h1>
        {animate ? <span className="nozzle motion-safe:animate-sweep" aria-hidden="true" /> : null}
      </div>
      <div
        className={`grid min-h-40 place-items-center rounded-md border border-dashed p-6 text-center text-muted-foreground ${animate ? "motion-safe:animate-print-in motion-safe:[animation-delay:220ms]" : ""}`}
        data-testid="empty-state"
      >
        <p className="m-0 max-w-[48ch]">{t(`areas.${area}.empty`)}</p>
      </div>
    </main>
  );
}
