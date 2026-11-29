import type { Project } from "@print-planner/contracts";
import { Clock, Layers, Weight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatDuration, formatGrams } from "./format.ts";

function Swatches({ colors }: { colors: string[] }) {
  return (
    <span className="flex" aria-hidden="true">
      {colors.map((color, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: colours can repeat within a project and the list is never reordered.
          key={index}
          className="-ml-1 size-3.5 rounded-full shadow-[0_0_0_2px_var(--pp-surface)] first:ml-0"
          style={{ background: color }}
        />
      ))}
    </span>
  );
}

// Time, plates, grams and filament colours of a project or an import profile, as one line of
// card meta.
export function ProjectMeta({
  project,
  timeTestId,
}: {
  project: Pick<Project, "plates" | "filaments" | "totalMinutes">;
  timeTestId: string;
}) {
  const { t, i18n } = useTranslation();
  const grams = project.plates.reduce((sum, plate) => sum + plate.filamentGrams, 0);
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">
      {project.plates.length > 0 ? (
        <>
          <span
            className="inline-flex items-center gap-1"
            data-testid={timeTestId}
            data-total-minutes={project.totalMinutes}
          >
            <Clock className="size-3.5" aria-hidden="true" />
            {formatDuration(t, project.totalMinutes)}
          </span>
          <span className="inline-flex items-center gap-1">
            <Layers className="size-3.5" aria-hidden="true" />
            {t("project.plateCount", { count: project.plates.length })}
          </span>
          <span className="inline-flex items-center gap-1">
            <Weight className="size-3.5" aria-hidden="true" />
            {formatGrams(t, i18n.language, grams)}
          </span>
        </>
      ) : (
        <span>{t("project.noEstimate")}</span>
      )}
      {project.filaments.length > 0 ? (
        <Swatches colors={project.filaments.map((filament) => filament.color)} />
      ) : null}
    </p>
  );
}
