import {
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  type Modifier,
  PointerSensor,
  type UniqueIdentifier,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Job, JobStatusChange } from "@print-planner/contracts";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { ArrowUpToLine, Check, Ellipsis, GripVertical, Play, Trash2, Undo2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, useState } from "react";
import { useTranslation } from "react-i18next";
import { AreaPage } from "./area-page.tsx";
import { burstFrom, coverIn, flyToArea, projectColor, projectColors } from "./celebrate.ts";
import { Button } from "./components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu.tsx";
import { useCountUp } from "./count-up.ts";
import { formatDuration } from "./format.ts";
import { cn } from "./lib/utils.ts";
import { PrintLoop, restartPrintLoop } from "./print-loop.tsx";
import { ProjectCover } from "./project-cover.tsx";
import { ProjectMeta } from "./project-meta.tsx";
import {
  changeJobStatus,
  projectsKey,
  type QueuePlace,
  queueQuery,
  removeJob,
  reorderQueue,
  undoMarkDone,
  undoRemoveJob,
} from "./projects-client.ts";
import { QueueTiles } from "./queue-tiles.tsx";
import { useUndoToast } from "./toasts.tsx";

const cardEase = [0.2, 0.8, 0.2, 1] as const;
const cardExit = { opacity: 0, scale: 0.95, transition: { duration: 0.24, ease: cardEase } };
const cardLayout = { layout: { duration: 0.32, ease: cardEase } };

// The stats line rises right after the title; cards follow one after another, capped after eight.
const statsDelay = { "--delay": 60 } as CSSProperties;
const cardStagger = { first: 110, step: 45, cappedAfter: 8 };

function cardDelay(index: number): CSSProperties {
  return {
    "--delay": cardStagger.first + Math.min(index, cardStagger.cappedAfter) * cardStagger.step,
  } as CSSProperties;
}

// A project queued several times shows which of its copies each job is, in queue order.
function copyNumbers(jobs: Job[]): Map<string, { number: number; count: number }> {
  const byProject = new Map<string, string[]>();
  for (const job of jobs) {
    const ids = byProject.get(job.project.id) ?? [];
    ids.push(job.id);
    byProject.set(job.project.id, ids);
  }
  const copies = new Map<string, { number: number; count: number }>();
  for (const ids of byProject.values()) {
    for (const [index, id] of ids.entries()) {
      copies.set(id, { number: index + 1, count: ids.length });
    }
  }
  return copies;
}

function indexOf(jobs: Job[], id: UniqueIdentifier): number {
  const index = jobs.findIndex((job) => job.id === id);
  if (index === -1) {
    throw new Error(`Job ${id} is not in the queue`);
  }
  return index;
}

function movedOnto(jobs: Job[], id: UniqueIdentifier, targetId: UniqueIdentifier): Job[] {
  return arrayMove(jobs, indexOf(jobs, id), indexOf(jobs, targetId));
}

function movedToTop(jobs: Job[], index: number): Job[] {
  const job = jobs[index];
  if (job === undefined) {
    throw new Error(`Job ${index} cannot move to the top of ${jobs.length}`);
  }
  return [job, ...jobs.slice(0, index), ...jobs.slice(index + 1)];
}

// Each move shows at once and is saved right away, one request after the other, so the last
// move always wins. Status changes share the scope, so a reorder never races a job leaving.
const queueScope = { id: "queue" };
const reorderKey = ["queue-order"];

function useMoveJob() {
  const queryClient = useQueryClient();
  const reorder = useMutation({
    mutationKey: reorderKey,
    scope: queueScope,
    mutationFn: reorderQueue,
    onSuccess: (jobs) => {
      // A later move is already on screen; its own answer arrives after this one.
      if (queryClient.isMutating({ mutationKey: reorderKey }) === 1) {
        queryClient.setQueryData(queueQuery.queryKey, jobs);
      }
    },
    onError: () => queryClient.invalidateQueries({ queryKey: queueQuery.queryKey }),
  });
  // Quick taps can come before the next render, so each move starts from the latest order.
  const apply = (reordered: (jobs: Job[]) => Job[]) => {
    const jobs = queryClient.getQueryData(queueQuery.queryKey);
    if (jobs === undefined) {
      throw new Error("The queue was moved before it was loaded");
    }
    const next = reordered(jobs);
    void queryClient.cancelQueries({ queryKey: queueQuery.queryKey });
    queryClient.setQueryData(queueQuery.queryKey, next);
    reorder.mutate(next.map((job) => job.id));
  };
  return {
    moveOnto: (id: UniqueIdentifier, targetId: UniqueIdentifier) =>
      apply((jobs) => movedOnto(jobs, id, targetId)),
    moveToTop: (index: number) => apply((jobs) => movedToTop(jobs, index)),
    failed: reorder.isError,
  };
}

// A started job changes in place and a done or removed one leaves at once; the server's answer
// then refreshes the queue, Ideas and Printed.
function useChangeJob() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const showUndo = useUndoToast();
  const refresh = () => queryClient.invalidateQueries({ queryKey: projectsKey });
  const change = useMutation({
    scope: queueScope,
    mutationFn: changeJobStatus,
    onSettled: refresh,
  });
  // Finishing and removing take a job out of the queue, so both remember its place for undo.
  const finish = useMutation({
    scope: queueScope,
    mutationFn: (place: QueuePlace) => changeJobStatus({ id: place.id, status: "done" }),
    onSuccess: (_job, place) => showUndo(t("queue.toast.done"), () => undoMarkDone(place)),
    onSettled: refresh,
  });
  const remove = useMutation({
    scope: queueScope,
    mutationFn: (place: QueuePlace) => removeJob(place.id),
    onSuccess: (_result, place) => showUndo(t("queue.toast.removed"), () => undoRemoveJob(place)),
    onSettled: refresh,
  });
  const placeOf = (id: string): QueuePlace => {
    const jobs = queryClient.getQueryData(queueQuery.queryKey) ?? [];
    const index = jobs.findIndex((job) => job.id === id);
    const job = jobs[index];
    if (job === undefined || job.status === "done") {
      throw new Error(`Job ${id} is not waiting or printing in the queue`);
    }
    return { id, projectId: job.project.id, status: job.status, index };
  };
  const show = (update: (jobs: Job[]) => Job[]) => {
    void queryClient.cancelQueries({ queryKey: queueQuery.queryKey });
    queryClient.setQueryData(queueQuery.queryKey, (jobs) =>
      jobs === undefined ? jobs : update(jobs),
    );
  };
  const leave = (id: string) => show((jobs) => jobs.filter((job) => job.id !== id));
  return {
    change: (id: string, status: JobStatusChange["status"]) => {
      if (status === "done") {
        const place = placeOf(id);
        leave(id);
        finish.mutate(place);
        return;
      }
      show((jobs) => jobs.map((job) => (job.id === id ? { ...job, status } : job)));
      change.mutate({ id, status });
    },
    remove: (id: string) => {
      const place = placeOf(id);
      leave(id);
      remove.mutate(place);
    },
    failed: change.isError || finish.isError || remove.isError,
  };
}

function JobMenu({
  job,
  isFirst,
  onMoveToTop,
  onMarkDone,
  onNotStarted,
  onRemove,
}: {
  job: Job;
  isFirst: boolean;
  onMoveToTop: () => void;
  onMarkDone: () => void;
  onNotStarted: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("queue.menu", { title: job.project.title })}
          data-testid="queue-job-menu"
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {isFirst ? null : (
          <DropdownMenuItem onSelect={onMoveToTop} data-testid="queue-job-to-top">
            <ArrowUpToLine aria-hidden="true" />
            {t("queue.moveToTop")}
          </DropdownMenuItem>
        )}
        {job.status === "queued" ? (
          <DropdownMenuItem onSelect={onMarkDone} data-testid="queue-job-mark-done">
            <Check aria-hidden="true" />
            {t("queue.markDone")}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={onNotStarted} data-testid="queue-job-not-started">
            <Undo2 aria-hidden="true" />
            {t("queue.notStarted")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem variant="destructive" onSelect={onRemove} data-testid="queue-job-remove">
          <Trash2 aria-hidden="true" />
          {t("queue.remove")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function JobActions({
  job,
  isFirst,
  actions,
}: {
  job: Job;
  isFirst: boolean;
  actions: JobCardActions;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-1">
      {job.status === "in_progress" ? (
        <>
          <span
            className="mr-1.5 inline-flex h-6 items-center gap-1.5 rounded-full bg-accent-soft px-2.5 font-[650] text-[12px] text-accent-text"
            data-testid="queue-job-printing"
          >
            <PrintLoop
              kind="chip"
              colors={["currentColor"]}
              loopKey={`job-${job.id}`}
              className="w-[17px]"
            />
            {t("queue.printing")}
          </span>
          <Button
            size="sm"
            onClick={(event) => actions.onStatus("done", event.currentTarget)}
            data-testid="queue-job-finish"
          >
            <Check aria-hidden="true" />
            {t("queue.finish")}
          </Button>
        </>
      ) : (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => actions.onStatus("in_progress", null)}
          data-testid="queue-job-start"
        >
          <Play aria-hidden="true" />
          {t("queue.start")}
        </Button>
      )}
      <JobMenu
        job={job}
        isFirst={isFirst}
        onMoveToTop={actions.onMoveToTop}
        onMarkDone={() => actions.onStatus("done", null)}
        onNotStarted={() => actions.onStatus("queued", null)}
        onRemove={actions.onRemove}
      />
    </div>
  );
}

type JobCardActions = {
  // The pressed button, when there is one on screen, is where a finished print bursts from.
  onStatus: (status: JobStatusChange["status"], button: HTMLElement | null) => void;
  onMoveToTop: () => void;
  onRemove: () => void;
};

// Dragging only ever changes the order, so the card follows the pointer up and down only.
const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });

function screenReaderMessages(t: TFunction, jobs: Job[]): Announcements {
  const title = (id: UniqueIdentifier) => jobs.find((job) => job.id === id)?.project.title;
  const at = (id: UniqueIdentifier) => ({
    position: jobs.findIndex((job) => job.id === id) + 1,
    count: jobs.length,
  });
  return {
    onDragStart: ({ active }) =>
      t("queue.drag.pickedUp", { title: title(active.id), ...at(active.id) }),
    onDragOver: ({ active, over }) =>
      over
        ? t("queue.drag.over", { title: title(active.id), ...at(over.id) })
        : t("queue.drag.outside", { title: title(active.id) }),
    onDragEnd: ({ active, over }) =>
      over
        ? t("queue.drag.dropped", { title: title(active.id), ...at(over.id) })
        : t("queue.drag.cancelled", { title: title(active.id), ...at(active.id) }),
    onDragCancel: ({ active }) =>
      t("queue.drag.cancelled", { title: title(active.id), ...at(active.id) }),
  };
}

function JobCard({
  job,
  position,
  copy,
  justStarted,
  actions,
  sortable,
  animateLayout,
}: {
  job: Job;
  position: number;
  copy: { number: number; count: number } | undefined;
  justStarted: boolean;
  actions: JobCardActions;
  sortable: boolean;
  animateLayout: boolean;
}) {
  const { t } = useTranslation();
  const { project } = job;
  const printing = job.status === "in_progress";
  const drag = useSortable({ id: job.id, disabled: !sortable });
  return (
    <motion.li
      layout={animateLayout}
      exit={cardExit}
      transition={cardLayout}
      className="grid"
      data-testid="queue-job"
      data-job-id={job.id}
      data-status={job.status}
    >
      <div
        ref={drag.setNodeRef}
        className={cn(
          "relative grid items-center gap-3.5 rounded-xl bg-card p-3 shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)] transition-[background-color,box-shadow] duration-200 motion-safe:animate-rise min-[720px]:flex min-[720px]:gap-4 min-[720px]:p-3.5",
          sortable ? "grid-cols-[auto_auto_minmax(0,1fr)]" : "grid-cols-[auto_minmax(0,1fr)]",
          printing &&
            "bg-[linear-gradient(120deg,color-mix(in_srgb,var(--pp-accent)_13%,var(--pp-surface))_0%,var(--pp-surface)_55%)] shadow-[0_14px_34px_-18px_color-mix(in_srgb,var(--pp-accent)_70%,transparent),var(--pp-shadow),inset_0_0_0_1.5px_color-mix(in_srgb,var(--pp-accent)_50%,transparent)]",
          drag.isDragging && "z-10 shadow-[var(--pp-shadow-pop),inset_0_0_0_1px_var(--pp-line)]",
        )}
        style={{
          ...cardDelay(position - 1),
          transform: CSS.Translate.toString(drag.transform),
          transition: drag.transition,
        }}
      >
        {printing && justStarted ? (
          <span
            className="pointer-events-none absolute inset-0 rounded-xl motion-safe:animate-flash"
            aria-hidden="true"
          />
        ) : null}
        {sortable ? (
          <button
            type="button"
            ref={drag.setActivatorNodeRef}
            className="-mx-1 flex h-11 w-7 flex-none cursor-grab touch-none items-center justify-center rounded-sm text-ink-3 transition-colors hover:bg-surface-2 hover:text-foreground active:cursor-grabbing [&_svg]:size-[18px]"
            aria-label={t("queue.drag.handle", { title: project.title })}
            data-testid="queue-job-handle"
            {...drag.attributes}
            {...drag.listeners}
          >
            <GripVertical aria-hidden="true" />
          </button>
        ) : null}
        <span
          className="hidden w-7 flex-none text-center font-bold font-display text-[19px] text-ink-3 min-[720px]:block"
          aria-hidden="true"
        >
          {position}
        </span>
        <ProjectCover project={project} className="size-16 flex-none rounded-[14px] text-[26px]" />
        <div className="grid min-w-0 flex-1 gap-1.5">
          <h2 className="m-0 flex min-w-0 items-baseline gap-2 font-[650] text-[15.5px] leading-snug">
            <span className="truncate" data-testid="queue-job-title">
              {project.title}
            </span>
            {copy && copy.count > 1 ? (
              <span className="flex-none font-semibold text-[12.5px] text-ink-3">
                {t("queue.copy", copy)}
              </span>
            ) : null}
          </h2>
          <ProjectMeta project={project} timeTestId="queue-job-time" />
        </div>
        {/* On phones the actions drop into a second row below a hairline. */}
        <div
          className={cn(
            "flex flex-none justify-end border-line border-t pt-2.5 min-[720px]:border-0 min-[720px]:pt-0",
            sortable ? "col-span-3" : "col-span-2",
          )}
        >
          <JobActions job={job} isFirst={position === 1} actions={actions} />
        </div>
      </div>
    </motion.li>
  );
}

export function QueuePage() {
  const { t } = useTranslation();
  const { data: jobs } = useSuspenseQuery(queueQuery);
  const copies = copyNumbers(jobs);
  const totalMinutes = useCountUp(jobs.reduce((sum, job) => sum + job.project.totalMinutes, 0));
  const moveJob = useMoveJob();
  const changeJob = useChangeJob();
  // Only a job started on this visit flashes; jobs already printing on load are just highlighted.
  const [startedId, setStartedId] = useState<string>();
  // A single job has nowhere to go, so dragging only exists for two or more.
  const sortable = jobs.length > 1;
  // Moving the cards apart while dragging is dnd-kit's job. Layout animation stays off until the
  // frame after the drop, so the dropped order is not animated a second time from the old places.
  const [dragging, setDragging] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const endDrag = () => requestAnimationFrame(() => setDragging(false));
  const drop = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) {
      moveJob.moveOnto(active.id, over.id);
    }
    endDrag();
  };

  return (
    <AreaPage area="queue">
      {jobs.length === 0 ? undefined : (
        <>
          <div
            className="-mt-3.5 mb-5 flex items-center justify-between gap-3 motion-safe:animate-rise"
            style={statsDelay}
          >
            <p className="m-0 text-[14px] text-ink-2" data-testid="queue-stats">
              {t("queue.stats", { count: jobs.length, duration: formatDuration(t, totalMinutes) })}
            </p>
          </div>
          <QueueTiles jobs={jobs} />
          {moveJob.failed ? (
            <p role="alert" className="m-0 mb-3 font-semibold text-[13px] text-destructive">
              {t("queue.reorderFailed")}
            </p>
          ) : null}
          {changeJob.failed ? (
            <p role="alert" className="m-0 mb-3 font-semibold text-[13px] text-destructive">
              {t("queue.statusFailed")}
            </p>
          ) : null}
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[verticalOnly]}
            accessibility={{
              announcements: screenReaderMessages(t, jobs),
              screenReaderInstructions: { draggable: t("queue.drag.instructions") },
            }}
            onDragStart={() => setDragging(true)}
            onDragEnd={drop}
            onDragCancel={endDrag}
          >
            <SortableContext items={jobs} strategy={verticalListSortingStrategy}>
              <ol className="m-0 grid list-none gap-2.5 p-0" data-testid="queue-list">
                <AnimatePresence initial={false}>
                  {jobs.map((job, index) => (
                    <JobCard
                      key={job.id}
                      job={job}
                      position={index + 1}
                      copy={copies.get(job.id)}
                      justStarted={job.id === startedId}
                      actions={{
                        onStatus: (next, button) => {
                          if (next === "in_progress") {
                            setStartedId(job.id);
                            restartPrintLoop(`job-${job.id}`);
                          }
                          if (next === "done") {
                            burstFrom(button, projectColors(job.project.filaments));
                            flyToArea(
                              coverIn(document.querySelector(`[data-job-id="${job.id}"]`)),
                              "printed",
                              projectColor(job.project.filaments),
                            );
                          }
                          changeJob.change(job.id, next);
                        },
                        onMoveToTop: () => moveJob.moveToTop(index),
                        onRemove: () => changeJob.remove(job.id),
                      }}
                      sortable={sortable}
                      animateLayout={!dragging}
                    />
                  ))}
                </AnimatePresence>
              </ol>
            </SortableContext>
          </DndContext>
        </>
      )}
    </AreaPage>
  );
}
