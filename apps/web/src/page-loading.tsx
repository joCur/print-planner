import { useTranslation } from "react-i18next";
import { PrintLoop } from "./print-loop.tsx";

// Fills the space the page would take, full screen or inside the app frame, and keeps the loop in
// its middle. Inside the frame on a phone the space under the floating tab bar stays free.
export function PageLoading() {
  const { t } = useTranslation();
  return (
    <div className="grid flex-1 place-items-center px-5 pt-10 pb-[calc(2.5rem+var(--pp-tab-bar-space))]">
      <div
        className="grid justify-items-center gap-3.5 text-center motion-safe:animate-rise"
        role="status"
        data-testid="page-loading"
      >
        <PrintLoop kind="large" className="w-[260px] max-w-full" />
        <div>
          <p className="m-0 font-bold font-display text-[19px] leading-tight">
            {t("loading.title")}
          </p>
          <p className="m-0 mt-1 text-[14px] text-ink-2">{t("loading.text")}</p>
        </div>
      </div>
    </div>
  );
}
