import { useTranslation } from "react-i18next";
import { cn } from "./lib/utils.ts";

// The logo is three stacked print layers on an accent tile.
export function Logo() {
  return (
    <span
      className="grid size-8 flex-none content-end justify-items-center gap-[2.5px] rounded-sm bg-primary pb-[7px] shadow-[0_6px_16px_-6px_color-mix(in_srgb,var(--pp-accent)_70%,transparent)]"
      aria-hidden="true"
    >
      <i className="block h-[3.5px] w-2 rounded-[2px] bg-primary-foreground" />
      <i className="block h-[3.5px] w-[13px] rounded-[2px] bg-primary-foreground" />
      <i className="block h-[3.5px] w-[18px] rounded-[2px] bg-primary-foreground" />
    </span>
  );
}

export function Wordmark({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2.5 font-bold font-display text-[19px] leading-none tracking-[-0.01em]",
        className,
      )}
    >
      <Logo />
      {t("app.title")}
    </span>
  );
}
