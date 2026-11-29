import { useTranslation } from "react-i18next";
import { cn } from "./lib/utils.ts";

// The logo is as small as a tab icon, where the full three-layer icon blurs, so it shares the
// simplified tab icon.
export function Logo() {
  return <img src="/favicon.svg" alt="" className="size-8 flex-none" data-testid="app-logo" />;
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
