import type { Project } from "@print-planner/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { Clock, Layers, Weight } from "lucide-react";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { AreaPage } from "./area-page.tsx";
import { formatDuration, formatGrams } from "./format.ts";
import { cn } from "./lib/utils.ts";
import { PlaceholderCover } from "./project-cover.tsx";
import { projectsQuery } from "./projects-client.ts";

// Cards rise one after another; beyond the eighth they all arrive together.
const cardStagger = { first: 90, step: 45, cappedAfter: 8 };

function cardDelay(index: number): CSSProperties {
  return {
    "--delay": cardStagger.first + Math.min(index, cardStagger.cappedAfter) * cardStagger.step,
  } as CSSProperties;
}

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

function IdeaCard({
  project,
  highlighted,
  index,
}: {
  project: Project;
  highlighted: boolean;
  index: number;
}) {
  const { t, i18n } = useTranslation();
  const grams = project.plates.reduce((sum, plate) => sum + plate.filamentGrams, 0);
  return (
    <li
      className={cn(
        "grid grid-cols-[96px_minmax(0,1fr)] overflow-hidden rounded-xl bg-card shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)] motion-safe:animate-rise min-[560px]:grid-cols-1 min-[560px]:grid-rows-[auto_1fr]",
        highlighted && "motion-safe:animate-rise-highlight",
      )}
      style={cardDelay(index)}
      data-testid="idea-card"
      data-project-id={project.id}
      data-highlighted={highlighted || undefined}
    >
      <div className="relative">
        <PlaceholderCover
          title={project.title}
          color={project.filaments[0]?.color}
          className="h-full min-h-[96px] text-[34px] min-[560px]:aspect-[4/3] min-[560px]:text-[52px]"
        />
        <span className="absolute top-2 left-2 hidden h-6 items-center rounded-full bg-[var(--pp-glass)] px-2.5 font-[650] text-[12px] text-foreground backdrop-blur-md min-[560px]:inline-flex">
          {t(`project.source.${project.source}`)}
        </span>
      </div>
      <div className="grid content-start gap-2 p-3.5 min-[560px]:p-4">
        <h2
          className="m-0 line-clamp-2 font-[650] text-[15.5px] leading-snug"
          data-testid="idea-title"
        >
          {project.title}
        </h2>
        <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">
          {project.plates.length > 0 ? (
            <>
              <span
                className="inline-flex items-center gap-1"
                data-testid="idea-total-time"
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
      </div>
    </li>
  );
}

export function IdeasPage() {
  const { data: projects } = useSuspenseQuery(projectsQuery);
  const addedProjectId = useRouterState({ select: (state) => state.location.state.addedProjectId });

  return (
    <AreaPage area="ideas">
      {projects.length === 0 ? undefined : (
        <ul
          className="m-0 grid list-none gap-2.5 p-0 min-[560px]:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] min-[560px]:gap-4"
          data-testid="ideas-list"
        >
          {projects.map((project, index) => (
            <IdeaCard
              key={project.id}
              project={project}
              index={index}
              highlighted={project.id === addedProjectId}
            />
          ))}
        </ul>
      )}
    </AreaPage>
  );
}
