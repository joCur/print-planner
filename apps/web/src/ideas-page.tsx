import type { Project } from "@print-planner/contracts";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Clock, Ellipsis, Layers, Pencil, Trash2, Weight } from "lucide-react";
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
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./components/ui/sheet.tsx";
import { formatDuration, formatGrams } from "./format.ts";
import { cn } from "./lib/utils.ts";
import { PlaceholderCover } from "./project-cover.tsx";
import { deleteProject, projectsQuery } from "./projects-client.ts";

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

function CardMenu({ project, onDelete }: { project: Project; onDelete: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="-mt-1.5 -mr-1.5"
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
        <DropdownMenuItem variant="destructive" onSelect={onDelete} data-testid="idea-delete">
          <Trash2 aria-hidden="true" />
          {t("project.delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DeleteProjectSheet({
  project,
  onClose,
}: {
  project: Project | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: deleteProject,
    onSuccess: async () => {
      onClose();
      await queryClient.invalidateQueries({ queryKey: projectsQuery.queryKey });
    },
  });

  return (
    <Sheet
      open={project !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          remove.reset();
          onClose();
        }
      }}
    >
      <SheetContent data-testid="delete-project-dialog">
        <SheetTitle>{t("project.deleteDialog.title")}</SheetTitle>
        <SheetDescription className="mt-[-8px] whitespace-normal text-[14px] text-ink-2">
          {t("project.deleteDialog.description", { title: project?.title ?? "" })}
        </SheetDescription>
        {remove.isError ? (
          <span role="alert" className="font-semibold text-[13px] text-destructive">
            {t("project.deleteDialog.failed")}
          </span>
        ) : null}
        <div className="flex justify-end gap-2.5">
          <Button variant="secondary" onClick={onClose}>
            {t("project.deleteDialog.cancel")}
          </Button>
          <Button
            variant="destructive"
            disabled={remove.isPending || project === undefined}
            onClick={() => {
              if (project) {
                remove.mutate(project.id);
              }
            }}
            data-testid="delete-project-confirm"
          >
            <Trash2 aria-hidden="true" />
            {t("project.deleteDialog.confirm")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function IdeaCard({
  project,
  highlighted,
  index,
  onDelete,
}: {
  project: Project;
  highlighted: boolean;
  index: number;
  onDelete: () => void;
}) {
  const { t, i18n } = useTranslation();
  const grams = project.plates.reduce((sum, plate) => sum + plate.filamentGrams, 0);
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
          "grid grid-cols-[96px_minmax(0,1fr)] overflow-hidden rounded-xl bg-card shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)] motion-safe:animate-rise min-[560px]:grid-cols-1 min-[560px]:grid-rows-[auto_1fr]",
          highlighted && "motion-safe:animate-rise-highlight",
        )}
        style={cardDelay(index)}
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
          <div className="flex items-start justify-between gap-2">
            <h2
              className="m-0 line-clamp-2 font-[650] text-[15.5px] leading-snug"
              data-testid="idea-title"
            >
              {project.title}
            </h2>
            <CardMenu project={project} onDelete={onDelete} />
          </div>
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
      </div>
    </motion.li>
  );
}

export function IdeasPage() {
  const { data: projects } = useSuspenseQuery(projectsQuery);
  const savedProjectId = useRouterState({ select: (state) => state.location.state.savedProjectId });
  const [deleting, setDeleting] = useState<Project>();

  return (
    <AreaPage area="ideas">
      {projects.length === 0 ? undefined : (
        <ul
          className="m-0 grid list-none gap-2.5 p-0 min-[560px]:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] min-[560px]:gap-4"
          data-testid="ideas-list"
        >
          <AnimatePresence initial={false}>
            {projects.map((project, index) => (
              <IdeaCard
                key={project.id}
                project={project}
                index={index}
                highlighted={project.id === savedProjectId}
                onDelete={() => setDeleting(project)}
              />
            ))}
          </AnimatePresence>
        </ul>
      )}
      <DeleteProjectSheet project={deleting} onClose={() => setDeleting(undefined)} />
    </AreaPage>
  );
}
