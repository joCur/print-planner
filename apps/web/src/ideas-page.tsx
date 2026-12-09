import type { Project } from "@print-planner/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Check,
  Ellipsis,
  ExternalLink,
  FolderInput,
  FolderPlus,
  ListPlus,
  Pencil,
  Trash2,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { AreaPage } from "./area-page.tsx";
import { CollectionCard } from "./collection-card.tsx";
import { CollectionNameSheet, MoveToCollectionSheet } from "./collection-sheets.tsx";
import { byName, collectionsQuery } from "./collections-client.ts";
import { Button } from "./components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu.tsx";
import { DeleteProjectSheet } from "./delete-project-sheet.tsx";
import { type CardSelection, useIdeaSelection, useLongPress } from "./idea-selection.tsx";
import { IdeaViewBar, NoIdeaFits, useShownIdeas } from "./idea-view.tsx";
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

export function cardDelay(index: number): CSSProperties {
  return {
    "--delay": cardStagger.first + Math.min(index, cardStagger.cappedAfter) * cardStagger.step,
  } as CSSProperties;
}

// Notes are stored trimmed, so their first line is never empty.
function firstLine(notes: string): string {
  const end = notes.indexOf("\n");
  return end === -1 ? notes : notes.slice(0, end);
}

// The actions an idea card offers; the page opens the matching sheet.
export interface IdeaActions {
  onQueue: (project: Project) => void;
  onDelete: (project: Project) => void;
  onMove: (project: Project) => void;
}

function CardMenu({
  project,
  className,
  onMove,
  onDelete,
}: {
  project: Project;
  className: string | undefined;
  onMove: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn("relative z-[1] -mt-1.5 -mr-1.5", className)}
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
        <DropdownMenuItem onSelect={onMove} data-testid="idea-move">
          <FolderInput aria-hidden="true" />
          {t("collections.move.open")}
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

// While selecting, the whole card is one checkbox: a tap selects or unselects the idea instead of
// opening it, and the card's own link and buttons rest.
function SelectToggle({
  project,
  selected,
  onToggle,
}: {
  project: Project;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <label
      className="absolute inset-0 z-[2] cursor-pointer rounded-xl transition-shadow duration-200 has-checked:shadow-[inset_0_0_0_2px_var(--pp-accent)] has-focus-visible:outline-2 has-focus-visible:outline-[var(--pp-accent)] has-focus-visible:outline-offset-2"
      data-testid="idea-select-toggle"
    >
      <input
        type="checkbox"
        className="sr-only"
        checked={selected}
        onChange={onToggle}
        aria-label={project.title}
        data-testid="idea-select-checkbox"
      />
      {/* On phones the cover's corner is free; from 560 px the source chip holds its left corner. */}
      <span
        className={cn(
          "absolute top-2 left-2 grid size-7 place-items-center rounded-full bg-[var(--pp-glass)] shadow-[inset_0_0_0_1.5px_var(--pp-line-strong)] backdrop-blur-md transition-colors duration-200 min-[560px]:right-2 min-[560px]:left-auto",
          selected && "bg-primary text-primary-foreground shadow-none",
        )}
        aria-hidden="true"
      >
        {selected ? <Check className="size-4 stroke-3 motion-safe:animate-pop" /> : null}
      </span>
    </label>
  );
}

function IdeaCard({
  project,
  highlighted,
  index,
  selection,
  onQueue,
  onMove,
  onDelete,
}: {
  project: Project;
  highlighted: boolean;
  index: number;
  selection: CardSelection;
  onQueue: () => void;
  onMove: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const { selecting } = selection;
  const selected = selection.isSelected(project.id);
  const longPress = useLongPress(() => selection.startWith(project.id), !selecting);
  const resting = selecting ? "opacity-35" : undefined;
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
      data-selected={selected || undefined}
      {...longPress}
    >
      <div
        className={cn(
          "relative grid grid-cols-[96px_minmax(0,1fr)] overflow-hidden rounded-xl bg-card shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)] transition-shadow duration-200 [-webkit-touch-callout:none] motion-safe:animate-rise pointer-coarse:select-none min-[560px]:grid-cols-1 min-[560px]:grid-rows-[auto_1fr]",
          highlighted && "motion-safe:animate-rise-highlight",
          selected && "shadow-[var(--pp-shadow),0_0_0_4px_var(--pp-accent-soft)]",
        )}
        style={cardDelay(index)}
        data-project-card=""
      >
        <div className="relative" inert={selecting}>
          <ProjectCover
            project={project}
            className="h-full min-h-[96px] min-[560px]:aspect-[4/3]"
          />
          <span className="absolute top-2 left-2 hidden h-6 items-center rounded-full bg-[var(--pp-glass)] px-2.5 font-[650] text-[12px] text-foreground backdrop-blur-md min-[560px]:inline-flex">
            {t(`project.source.${project.source}`)}
          </span>
        </div>
        <div className="flex flex-col gap-2 p-3.5 min-[560px]:p-4" inert={selecting}>
          <div className="flex items-start justify-between gap-2">
            <h2
              className="m-0 line-clamp-2 font-[650] text-[15.5px] leading-snug"
              data-testid="idea-title"
            >
              <ProjectLink projectId={project.id} className="after:rounded-xl">
                {project.title}
              </ProjectLink>
            </h2>
            <CardMenu project={project} className={resting} onMove={onMove} onDelete={onDelete} />
          </div>
          <ProjectMeta project={project} timeTestId="idea-total-time" />
          {project.notes === null ? null : (
            <NoteLine note={firstLine(project.notes)} lines="one" testId="idea-note" />
          )}
          <Button
            variant="tint"
            size="sm"
            className={cn("relative z-[1] mt-auto self-start", resting)}
            onClick={onQueue}
            data-testid="idea-queue"
          >
            <ListPlus aria-hidden="true" />
            {t("queueSheet.open")}
          </Button>
        </div>
        {selecting ? (
          <SelectToggle
            project={project}
            selected={selected}
            onToggle={() => selection.toggle(project.id)}
          />
        ) : null}
      </div>
    </motion.li>
  );
}

// Ideas and collections share one grid, so their cards line up. At most five columns: on wider
// screens the cards grow instead of more joining the row.
export const ideaGridClass =
  "m-0 grid list-none gap-2.5 p-0 min-[560px]:grid-cols-[repeat(auto-fill,minmax(max(220px,calc((100%_-_4*1rem)/5)),1fr))] min-[560px]:gap-4";

function IdeaList({
  projects,
  highlightedIds,
  actions,
  selection,
}: {
  projects: Project[];
  highlightedIds?: string[] | undefined;
  actions: IdeaActions;
  selection: CardSelection;
}) {
  return (
    <ul className={ideaGridClass} data-testid="ideas-list">
      <AnimatePresence initial={false}>
        {projects.map((project, index) => (
          <IdeaCard
            key={project.id}
            project={project}
            index={index}
            highlighted={highlightedIds?.includes(project.id) === true}
            selection={selection}
            onQueue={() => actions.onQueue(project)}
            onMove={() => actions.onMove(project)}
            onDelete={() => actions.onDelete(project)}
          />
        ))}
      </AnimatePresence>
    </ul>
  );
}

// The ideas that fit into the chosen print time, or a note that none does.
export function FittingIdeas({
  ideas,
  highlightedIds,
  actions,
  selection,
}: {
  ideas: Project[];
  highlightedIds?: string[] | undefined;
  actions: IdeaActions;
  selection: CardSelection;
}) {
  return ideas.length === 0 ? (
    <NoIdeaFits />
  ) : (
    <IdeaList
      projects={ideas}
      highlightedIds={highlightedIds}
      actions={actions}
      selection={selection}
    />
  );
}

// The sheets an idea card opens. A page renders them outside its list, so a sheet still slides out
// after its idea has left the list.
export function useIdeaSheets(): { actions: IdeaActions; sheets: ReactNode } {
  const [deleting, setDeleting] = useState<Project>();
  const [queuing, setQueuing] = useState<Project>();
  const [moving, setMoving] = useState<Project[]>();
  return {
    actions: {
      onQueue: setQueuing,
      onDelete: setDeleting,
      onMove: (project) => setMoving([project]),
    },
    sheets: (
      <>
        <QueueProjectSheet project={queuing} onClose={() => setQueuing(undefined)} />
        <MoveToCollectionSheet
          projects={moving}
          onClose={() => setMoving(undefined)}
          onMoved={() => setMoving(undefined)}
        />
        <DeleteProjectSheet project={deleting} onClose={() => setDeleting(undefined)} />
      </>
    ),
  };
}

const sectionTitleClass =
  "m-0 mb-3 font-bold font-display text-[19px] leading-tight tracking-[-0.01em] motion-safe:animate-rise lg:text-[21px]";

export function IdeasPage() {
  const { t, i18n } = useTranslation();
  const { data: projects } = useSuspenseQuery(ideasQuery);
  const { data: collections } = useSuspenseQuery(collectionsQuery);
  const savedProjectIds = useRouterState({
    select: (state) => state.location.state.savedProjectIds,
  });
  const { actions, sheets } = useIdeaSheets();
  const [naming, setNaming] = useState(false);
  // A chosen print time looks through every idea, those in collections too, and lists the fitting
  // ones together in place of the collections and the loose ideas.
  const { shown, filtered } = useShownIdeas(projects);
  const loose = shown.filter((project) => project.collection === null);
  const sorted = collections.toSorted(byName(i18n.language));
  const { selection, selectButton, bar } = useIdeaSelection(filtered ? shown : loose);

  return (
    <>
      <AreaPage
        area="ideas"
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setNaming(true)}
            data-testid="collection-new"
          >
            <FolderPlus aria-hidden="true" />
            {t("collections.new")}
          </Button>
        }
      >
        {projects.length === 0 && collections.length === 0 ? undefined : (
          <>
            {projects.length === 0 ? null : (
              <IdeaViewBar total={projects.length} fitting={shown.length} select={selectButton} />
            )}
            {filtered && projects.length > 0 ? (
              <FittingIdeas
                ideas={shown}
                highlightedIds={savedProjectIds}
                actions={actions}
                selection={selection}
              />
            ) : (
              <div className="grid gap-7 lg:gap-9">
                {sorted.length === 0 ? null : (
                  // Only ideas can be selected, so the collections rest meanwhile.
                  <section
                    aria-labelledby="collections-title"
                    inert={selection.selecting}
                    className={cn(
                      "transition-opacity duration-200",
                      selection.selecting && "opacity-45",
                    )}
                    data-testid="collections-section"
                  >
                    <h2 id="collections-title" className={sectionTitleClass}>
                      {t("collections.title")}
                    </h2>
                    <ul className={ideaGridClass} data-testid="collections-list">
                      {sorted.map((collection, index) => (
                        <CollectionCard
                          key={collection.id}
                          collection={collection}
                          ideas={projects.filter(
                            (project) => project.collection?.id === collection.id,
                          )}
                          style={cardDelay(index)}
                        />
                      ))}
                    </ul>
                  </section>
                )}
                {loose.length === 0 ? null : (
                  <section aria-labelledby={sorted.length === 0 ? undefined : "loose-ideas-title"}>
                    {sorted.length === 0 ? null : (
                      <h2 id="loose-ideas-title" className={sectionTitleClass}>
                        {t("collections.loose")}
                      </h2>
                    )}
                    <IdeaList
                      projects={loose}
                      highlightedIds={savedProjectIds}
                      actions={actions}
                      selection={selection}
                    />
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </AreaPage>
      {/* Outside the area, so the area shows its empty state while the last idea's sheet slides out. */}
      {sheets}
      {bar}
      <CollectionNameSheet open={naming} onClose={() => setNaming(false)} />
    </>
  );
}
