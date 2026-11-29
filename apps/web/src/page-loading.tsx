import { useTranslation } from "react-i18next";
import { PrintLoop } from "./print-loop.tsx";

export function PageLoading() {
  const { t } = useTranslation();
  return (
    <div
      className="grid justify-items-center gap-3.5 px-5 pt-14 pb-10 text-center motion-safe:animate-rise"
      role="status"
      data-testid="page-loading"
    >
      <PrintLoop kind="large" className="w-[260px] max-w-full" />
      <div>
        <p className="m-0 font-bold font-display text-[19px] leading-tight">{t("loading.title")}</p>
        <p className="m-0 mt-1 text-[14px] text-ink-2">{t("loading.text")}</p>
      </div>
    </div>
  );
}
