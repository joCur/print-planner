import type { Project } from "@print-planner/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Ellipsis, ExternalLink, ListPlus, Pencil, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, useState } from "react";
import { useTranslation } from "react-i18next";
import { AreaPage } from "./area-page.tsx";
import { Button } from "./components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu.tsx";
import { DeleteProjectSheet } from "./delete-project-sheet.tsx";
import { cn } from "./lib/utils.ts";
import { NoteLine } from "./note-line.tsx";
import { ProjectCover } from "./project-cover.tsx";
import { ProjectLink } from "./project-link.tsx";
import { ProjectMeta } from "./project-meta.tsx";
import { ideasQuery } from "./projects-client.ts";
import { QueueProjectSheet } from "./queue-project-sheet.tsx";

const cardEase = [0.2, 0.8, 0.2, 1] as const;
const cardExit = { opacity: 0, scale: 0.95, transition: { duration: 0.24, ease: cardEase } };
const cardLayout = { layout: { duration: 0.32, ease: cardEase } };

// Cards rise one after another; beyond the eighth they all arrive together.
const cardStagger = { first: 90, step: 45, cappedAfter: 8 };

function cardDelay(index: number): CSSProperties {
  return {
    "--delay": cardStagger.first + Math.min(index, cardStagger.cappedAfter) * cardStagger.step,
  } as CSSProperties;
}

// Notes are stored trimmed, so their first line is never empty.
function firstLine(notes: string): string {
  const end = notes.indexOf("\n");
  return end === -1 ? notes : notes.slice(0, end);
}

function CardMenu({ project, onDelete }: { project: Project; onDelete: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative z-[1] -mt-1.5 -mr-1.5"
          aria-label={t("project.menu", { title: project.title })}
          data-testid="idea-menu"
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onSelect={() =>
            navigate({ to: "/projects/$projectId/edit", params: { projectId: project.id } })
          }
          data-testid="idea-edit"
        >
          <Pencil aria-hidden="true" />
          {t("project.edit")}
        </DropdownMenuItem>
        {project.link === null ? null : (
          <DropdownMenuItem asChild data-testid="idea-open-link">
            <a href={project.link} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true" />
              {t("project.openLink")}
            </a>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem variant="destructive" onSelect={onDelete} data-testid="idea-delete">
          <Trash2 aria-hidden="true" />
          {t("project.delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function IdeaCard({
  project,
  highlighted,
  index,
  onQueue,
  onDelete,
}: {
  project: Project;
  highlighted: boolean;
  index: number;
  onQueue: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  return (
    // The list item carries the layout and exit motion; the card inside keeps its CSS entrance.
    <motion.li
      layout
      exit={cardExit}
      transition={cardLayout}
      className="grid"
      data-testid="idea-card"
      data-project-id={project.id}
      data-highlighted={highlighted || undefined}
    >
      <div
        className={cn(
          "relative grid grid-cols-[96px_minmax(0,1fr)] overflow-hidden rounded-xl bg-card shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)] motion-safe:animate-rise min-[560px]:grid-cols-1 min-[560px]:grid-rows-[auto_1fr]",
          highlighted && "motion-safe:animate-rise-highlight",
        )}
        style={cardDelay(index)}
        data-project-card=""
      >
        <div className="relative">
          <ProjectCover
            project={project}
            className="h-full min-h-[96px] min-[560px]:aspect-[4/3]"
          />
          <span className="absolute top-2 left-2 hidden h-6 items-center rounded-full bg-[var(--pp-glass)] px-2.5 font-[650] text-[12px] text-foreground backdrop-blur-md min-[560px]:inline-flex">
            {t(`project.source.${project.source}`)}
          </span>
        </div>
        <div className="flex flex-col gap-2 p-3.5 min-[560px]:p-4">
          <div className="flex items-start justify-between gap-2">
            <h2
              className="m-0 line-clamp-2 font-[650] text-[15.5px] leading-snug"
              data-testid="idea-title"
            >
              <ProjectLink projectId={project.id} className="after:rounded-xl">
                {project.title}
              </ProjectLink>
            </h2>
            <CardMenu project={project} onDelete={onDelete} />
          </div>
          <ProjectMeta project={project} timeTestId="idea-total-time" />
          {project.notes === null ? null : (
            <NoteLine note={firstLine(project.notes)} lines="one" testId="idea-note" />
          )}
          <Button
            variant="tint"
            size="sm"
            className="relative z-[1] mt-auto self-start"
            onClick={onQueue}
            data-testid="idea-queue"
          >
            <ListPlus aria-hidden="true" />
            {t("queueSheet.open")}
          </Button>
        </div>
      </div>
    </motion.li>
  );
}

export function IdeasPage() {
  const { data: projects } = useSuspenseQuery(ideasQuery);
  const savedProjectIds = useRouterState({
    select: (state) => state.location.state.savedProjectIds,
  });
  const [deleting, setDeleting] = useState<Project>();
  const [queuing, setQueuing] = useState<Project>();

  return (
    <>
      <AreaPage area="ideas">
        {projects.length === 0 ? undefined : (
          // At most five columns: on wider screens the cards grow instead of more joining the row.
          <ul
            className="m-0 grid list-none gap-2.5 p-0 min-[560px]:grid-cols-[repeat(auto-fill,minmax(max(220px,calc((100%_-_4*1rem)/5)),1fr))] min-[560px]:gap-4"
            data-testid="ideas-list"
          >
            <AnimatePresence initial={false}>
              {projects.map((project, index) => (
                <IdeaCard
                  key={project.id}
                  project={project}
                  index={index}
                  highlighted={savedProjectIds?.includes(project.id) === true}
                  onQueue={() => setQueuing(project)}
                  onDelete={() => setDeleting(project)}
                />
              ))}
            </AnimatePresence>
          </ul>
        )}
      </AreaPage>
      {/* Outside the area, so the area shows its empty state while the last idea's sheet slides out. */}
      <QueueProjectSheet project={queuing} onClose={() => setQueuing(undefined)} />
      <DeleteProjectSheet project={deleting} onClose={() => setDeleting(undefined)} />
    </>
  );
}
