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
import {
  ArrowUpToLine,
  Check,
  ChevronDown,
  ChevronUp,
  Ellipsis,
  GripVertical,
  Play,
  StickyNote,
  Trash2,
  Undo2,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, type RefObject, useRef, useState } from "react";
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
import { type DueHint, withDueHints } from "./due-hints.ts";
import { formatDuration } from "./format.ts";
import { JobNoteSheet } from "./job-note-sheet.tsx";
import { cn } from "./lib/utils.ts";
import { NoteLine } from "./note-line.tsx";
import { PrintLoop, restartPrintLoop } from "./print-loop.tsx";
import { ProjectCover } from "./project-cover.tsx";
import { ProjectLink } from "./project-link.tsx";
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
import { FinishTime, QueueTiles, useNow } from "./queue-tiles.tsx";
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

function movedBy(jobs: Job[], id: string, places: number): Job[] {
  const index = indexOf(jobs, id);
  const target = index + places;
  if (target < 0 || target >= jobs.length) {
    throw new Error(`Job ${id} cannot move ${places} places in a queue of ${jobs.length}`);
  }
  return arrayMove(jobs, index, target);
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
    moveBy: (id: string, places: number) => apply((jobs) => movedBy(jobs, id, places)),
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
    return { id, projectId: job.project.id, status: job.status, note: job.note, index };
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
  onEditNote,
  onRemove,
}: {
  job: Job;
  isFirst: boolean;
  onMoveToTop: () => void;
  onMarkDone: () => void;
  onNotStarted: () => void;
  onEditNote: () => void;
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
        <DropdownMenuItem onSelect={onEditNote} data-testid="queue-job-edit-note">
          <StickyNote aria-hidden="true" />
          {job.note === null ? t("jobNote.add") : t("jobNote.edit")}
        </DropdownMenuItem>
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
    <div className="relative z-[1] flex items-center gap-1">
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
        onEditNote={actions.onEditNote}
        onRemove={actions.onRemove}
      />
    </div>
  );
}

type JobCardActions = {
  // The pressed button, when there is one on screen, is where a finished print bursts from.
  onStatus: (status: JobStatusChange["status"], button: HTMLElement | null) => void;
  onMoveToTop: () => void;
  onMove: (places: -1 | 1) => void;
  onEditNote: () => void;
  onRemove: () => void;
};

// Dragging only ever changes the order, so the card follows the pointer up and down only, and
// no further than the list reaches. The list is measured on every move because dragging near the
// edge of the window scrolls it along.
function withinList(list: RefObject<HTMLOListElement | null>): Modifier {
  return ({ transform, draggingNodeRect }) => {
    const vertical = { ...transform, x: 0 };
    // Before a card is picked up there is nothing to keep in place.
    if (draggingNodeRect === null) {
      return vertical;
    }
    if (list.current === null) {
      throw new Error("A job is dragged while the queue list is not on screen");
    }
    const bounds = list.current.getBoundingClientRect();
    const highest = bounds.top - draggingNodeRect.top;
    const lowest = bounds.bottom - draggingNodeRect.bottom;
    return { ...vertical, y: Math.min(Math.max(transform.y, highest), lowest) };
  };
}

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

// Rows and the header row share one column layout, so every column lines up. Phones keep cards with
// the finish time and the actions on a second row, and a printing job's wider actions on a row of
// their own. From 720 px the queue is a table, and the place number only gets a column from 1200 px
// so the project name keeps room on narrower screens.
const columns = {
  sortable: {
    phone: "grid-cols-[30px_46px_minmax(0,1fr)_auto] pl-1",
    waiting: "[grid-template-areas:'hd_cv_bd_bd'_'hd_et_et_ac']",
    printing: "[grid-template-areas:'hd_cv_bd_bd'_'hd_et_et_et'_'hd_ac_ac_ac']",
    table:
      "min-[720px]:grid-cols-[30px_48px_minmax(0,1fr)_150px_200px] min-[720px]:[grid-template-areas:'hd_cv_bd_et_ac'] min-[720px]:pl-1.5 min-[1200px]:grid-cols-[30px_26px_48px_minmax(0,1fr)_180px_210px] min-[1200px]:[grid-template-areas:'hd_ps_cv_bd_et_ac']",
  },
  fixed: {
    phone: "grid-cols-[46px_minmax(0,1fr)_auto]",
    waiting: "[grid-template-areas:'cv_bd_bd'_'et_et_ac']",
    printing: "[grid-template-areas:'cv_bd_bd'_'et_et_et'_'ac_ac_ac']",
    table:
      "min-[720px]:grid-cols-[48px_minmax(0,1fr)_150px_200px] min-[720px]:[grid-template-areas:'cv_bd_et_ac'] min-[720px]:pl-4 min-[1200px]:grid-cols-[26px_48px_minmax(0,1fr)_180px_210px] min-[1200px]:[grid-template-areas:'ps_cv_bd_et_ac']",
  },
};

function QueueHeader({ sortable }: { sortable: boolean }) {
  const { t } = useTranslation();
  const layout = sortable ? columns.sortable : columns.fixed;
  return (
    <div
      className={cn(
        "hidden items-center gap-x-3.5 border-line border-b py-[11px] pr-4 font-[650] text-[12px] text-ink-3 uppercase tracking-[0.04em] min-[720px]:grid",
        layout.phone,
        layout.table,
      )}
      aria-hidden="true"
      data-testid="queue-header"
    >
      <span className="hidden text-center [grid-area:ps] min-[1200px]:block">
        {t("queue.columns.position")}
      </span>
      <span className="[grid-column:cv-start/bd-end]">{t("queue.columns.project")}</span>
      <span className="[grid-area:et]">{t("queue.columns.finish")}</span>
      <span className="text-right [grid-area:ac]">{t("queue.columns.actions")}</span>
    </div>
  );
}

// Phones leave out the weekday, so the chip fits next to the job's actions.
function DueChip({ due }: { due: NonNullable<DueHint["due"]> }) {
  const { t, i18n } = useTranslation();
  const day = { day: "numeric", month: "short" } as const;
  const label = (date: string) =>
    due.fits ? t("queue.due.fits", { date }) : t("queue.due.late", { date });
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 font-[650] text-[12px]",
        due.fits ? "bg-ok-soft text-ok" : "bg-danger-soft text-destructive",
      )}
      data-testid="queue-job-due"
      data-due={due.fits ? "fits" : "late"}
    >
      <span className="min-[720px]:hidden">
        {label(new Intl.DateTimeFormat(i18n.language, day).format(due.date))}
      </span>
      <span className="hidden min-[720px]:inline">
        {label(
          new Intl.DateTimeFormat(i18n.language, { weekday: "short", ...day }).format(due.date),
        )}
      </span>
    </span>
  );
}

// When the job is done if the queue is printed back to back from now, and whether that meets its
// project's due date.
function JobFinish({ hint, now }: { hint: DueHint; now: Date }) {
  const { t } = useTranslation();
  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 self-stretch border-line border-t pt-2.5 text-[13px] text-ink-2 [grid-area:et] min-[720px]:grid min-[720px]:justify-items-start min-[720px]:gap-1 min-[720px]:self-center min-[720px]:border-0 min-[720px]:pt-0"
      data-testid="queue-job-finish-at"
    >
      <b className="font-[650] text-[14px] text-foreground">
        <FinishTime now={now} minutes={hint.finishMinutes} testId="queue-job-finish-time" />
      </b>
      <span
        className="min-[720px]:text-[12.5px] min-[720px]:text-ink-3"
        data-testid="queue-job-finish-in"
        data-minutes={hint.finishMinutes}
      >
        {t("queue.finishIn", { duration: formatDuration(t, hint.finishMinutes) })}
      </span>
      {hint.due ? <DueChip due={hint.due} /> : null}
    </div>
  );
}

// The arrows hide until the row is hovered or focused, except where there is no hover to reveal
// them.
const moveButtonClass =
  "grid h-6 w-7 place-items-center rounded-[7px] text-ink-3 transition-[color,background-color,opacity] duration-150 hover:bg-surface-3 hover:text-foreground focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 min-[720px]:[@media(hover:hover)]:opacity-0 [&_svg]:size-4";

// Moving a row re-inserts it in the list, which drops the focus, so the pressed arrow takes it
// back; at the top or bottom it falls to the grip.
function refocus(id: string, direction: "up" | "down") {
  requestAnimationFrame(() => {
    const row = document.querySelector(`[data-job-id="${id}"]`);
    const target =
      row?.querySelector<HTMLElement>(`[data-move="${direction}"]`) ??
      row?.querySelector<HTMLElement>("[data-move=grip]");
    target?.focus();
  });
}

function QueueHandle({
  job,
  isFirst,
  isLast,
  drag,
  onMove,
}: {
  job: Job;
  isFirst: boolean;
  isLast: boolean;
  drag: ReturnType<typeof useSortable>;
  onMove: (places: -1 | 1) => void;
}) {
  const { t } = useTranslation();
  const title = job.project.title;
  return (
    <div className="relative z-[1] grid grid-rows-[1fr_auto_1fr] justify-items-center self-stretch [grid-area:hd]">
      {isFirst ? (
        <span />
      ) : (
        <button
          type="button"
          className={cn(moveButtonClass, "self-end")}
          aria-label={t("queue.moveUp", { title })}
          data-move="up"
          data-testid="queue-job-move-up"
          onClick={() => {
            onMove(-1);
            refocus(job.id, "up");
          }}
        >
          <ChevronUp aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        ref={drag.setActivatorNodeRef}
        className={cn(
          "flex h-[30px] w-7 cursor-grab touch-none items-center justify-center rounded-[7px] text-ink-3 transition-colors hover:bg-surface-3 hover:text-foreground active:cursor-grabbing [&_svg]:size-[18px]",
          drag.isDragging && "cursor-grabbing text-accent-text",
        )}
        aria-label={t("queue.drag.handle", { title })}
        data-move="grip"
        data-testid="queue-job-handle"
        {...drag.attributes}
        {...drag.listeners}
      >
        <GripVertical aria-hidden="true" />
      </button>
      {isLast ? (
        <span />
      ) : (
        <button
          type="button"
          className={cn(moveButtonClass, "self-start")}
          aria-label={t("queue.moveDown", { title })}
          data-move="down"
          data-testid="queue-job-move-down"
          onClick={() => {
            onMove(1);
            refocus(job.id, "down");
          }}
        >
          <ChevronDown aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function JobCard({
  job,
  position,
  isLast,
  copy,
  hint,
  now,
  justStarted,
  actions,
  sortable,
  animateLayout,
}: {
  job: Job;
  position: number;
  isLast: boolean;
  copy: { number: number; count: number } | undefined;
  hint: DueHint;
  now: Date;
  justStarted: boolean;
  actions: JobCardActions;
  sortable: boolean;
  animateLayout: boolean;
}) {
  const { t } = useTranslation();
  const { project } = job;
  const printing = job.status === "in_progress";
  const late = hint.due?.fits === false;
  const layout = sortable ? columns.sortable : columns.fixed;
  const drag = useSortable({ id: job.id, disabled: !sortable });
  // Moving a row takes it out of the list and puts it back, and the browser then plays its entrance
  // again, so the card drops the entrance once it has risen.
  const [risen, setRisen] = useState(false);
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
          "group relative grid items-center gap-x-3 gap-y-2.5 rounded-xl bg-card py-3 pr-3 shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)] transition-[background-color,box-shadow] duration-200 hover:bg-surface-2 min-[720px]:min-h-[76px] min-[720px]:gap-x-3.5 min-[720px]:rounded-none min-[720px]:py-2.5 min-[720px]:pr-4 min-[720px]:shadow-none",
          layout.phone,
          printing ? layout.printing : layout.waiting,
          layout.table,
          !risen && "motion-safe:animate-rise",
          !sortable && "pl-3",
          printing &&
            "bg-[linear-gradient(120deg,color-mix(in_srgb,var(--pp-accent)_13%,var(--pp-surface))_0%,var(--pp-surface)_55%)] shadow-[0_14px_34px_-18px_color-mix(in_srgb,var(--pp-accent)_70%,transparent),var(--pp-shadow),inset_0_0_0_1.5px_color-mix(in_srgb,var(--pp-accent)_50%,transparent)] min-[720px]:bg-[linear-gradient(90deg,color-mix(in_srgb,var(--pp-accent)_14%,var(--pp-surface)),var(--pp-surface)_60%)] min-[720px]:shadow-[inset_3px_0_0_var(--pp-accent)] hover:bg-[linear-gradient(90deg,color-mix(in_srgb,var(--pp-accent)_16%,var(--pp-surface-2)),var(--pp-surface-2)_60%)]",
          drag.isDragging &&
            "z-10 shadow-[var(--pp-shadow-pop),inset_0_0_0_1px_var(--pp-line)] min-[720px]:rounded-xl min-[720px]:bg-surface-2 min-[720px]:shadow-[var(--pp-shadow-pop)]",
        )}
        style={{
          ...cardDelay(position - 1),
          transform: CSS.Translate.toString(drag.transform),
          transition: drag.transition,
        }}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) {
            setRisen(true);
          }
        }}
        data-project-card=""
      >
        {late ? (
          <span
            className={cn(
              "pointer-events-none absolute inset-0 rounded-xl shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--pp-danger)_40%,transparent)] min-[720px]:rounded-none min-[720px]:shadow-[inset_3px_0_0_var(--pp-danger)]",
              drag.isDragging && "min-[720px]:rounded-xl",
            )}
            aria-hidden="true"
          />
        ) : null}
        {printing && justStarted ? (
          <span
            className="pointer-events-none absolute inset-0 rounded-xl motion-safe:animate-flash min-[720px]:rounded-none"
            aria-hidden="true"
          />
        ) : null}
        {sortable ? (
          <QueueHandle
            job={job}
            isFirst={position === 1}
            isLast={isLast}
            drag={drag}
            onMove={actions.onMove}
          />
        ) : null}
        <span
          className={cn(
            "hidden text-center font-bold font-display text-[15px] leading-none [grid-area:ps] min-[1200px]:block",
            printing ? "text-accent-text" : "text-ink-3",
          )}
          aria-hidden="true"
        >
          {position}
        </span>
        <ProjectCover
          project={project}
          className="size-[46px] rounded-xl [grid-area:cv] min-[720px]:size-12"
        />
        <div className="grid min-w-0 gap-1.5 [grid-area:bd]">
          <h2 className="m-0 flex min-w-0 items-baseline gap-2 font-[650] text-[15.5px] leading-snug">
            <ProjectLink
              projectId={project.id}
              className="truncate after:rounded-xl min-[720px]:after:rounded-none"
            >
              <span data-testid="queue-job-title">{project.title}</span>
            </ProjectLink>
            {copy && copy.count > 1 ? (
              <span className="flex-none font-semibold text-[12.5px] text-ink-3">
                {t("queue.copy", copy)}
              </span>
            ) : null}
          </h2>
          <ProjectMeta project={project} timeTestId="queue-job-time" />
          {job.note === null ? null : (
            <button
              type="button"
              className="relative z-[1] -mx-1.5 cursor-pointer justify-self-start rounded-md px-1.5 py-0.5 text-left transition-colors duration-150 hover:bg-surface-3"
              onClick={actions.onEditNote}
              aria-label={t("jobNote.editNamed", { note: job.note })}
              data-testid="queue-job-note-open"
            >
              <NoteLine note={job.note} lines="two" testId="queue-job-note" />
            </button>
          )}
        </div>
        <JobFinish hint={hint} now={now} />
        <div
          className={cn(
            "flex justify-end self-stretch [grid-area:ac] min-[720px]:m-0 min-[720px]:self-center min-[720px]:border-0 min-[720px]:p-0",
            // The hairline above the second row runs on through the gap after the finish time.
            !printing && "-ml-3 border-line border-t pt-2.5 pl-3",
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
  const now = useNow();
  const copies = copyNumbers(jobs);
  // Worked out from the order on screen, so a moved job and the ones it passed update at once.
  const rows = withDueHints(jobs, now);
  const totalMinutes = useCountUp(jobs.reduce((sum, job) => sum + job.project.totalMinutes, 0));
  const moveJob = useMoveJob();
  const changeJob = useChangeJob();
  // Only a job started on this visit flashes; jobs already printing on load are just highlighted.
  const [startedId, setStartedId] = useState<string>();
  const [editingNote, setEditingNote] = useState<Job>();
  // A single job has nowhere to go, so dragging only exists for two or more.
  const sortable = jobs.length > 1;
  // Moving the cards apart while dragging is dnd-kit's job; on drop it clears their offsets in one
  // render. The query only reports the new order a task later, so the page renders itself along
  // with the drop and reads the new order there; otherwise the cards would jump back to the old
  // order for a frame. Layout animation stays off until the frame after the drop, so the dropped
  // order is not animated a second time from the old places.
  const [drag, setDrag] = useState<"idle" | "dragging" | "dropped">("idle");
  const list = useRef<HTMLOListElement>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const endDrag = () => {
    setDrag("dropped");
    requestAnimationFrame(() => setDrag("idle"));
  };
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
          <QueueTiles jobs={jobs} now={now} />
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
            modifiers={[withinList(list)]}
            accessibility={{
              announcements: screenReaderMessages(t, jobs),
              screenReaderInstructions: { draggable: t("queue.drag.instructions") },
            }}
            onDragStart={() => setDrag("dragging")}
            onDragEnd={drop}
            onDragCancel={endDrag}
          >
            <SortableContext items={jobs} strategy={verticalListSortingStrategy}>
              <div className="min-[720px]:overflow-clip min-[720px]:rounded-xl min-[720px]:border min-[720px]:border-line min-[720px]:bg-card min-[720px]:shadow-[var(--pp-shadow)]">
                <QueueHeader sortable={sortable} />
                <ol
                  ref={list}
                  className="m-0 grid list-none gap-2.5 p-0 min-[720px]:gap-0 min-[720px]:divide-y min-[720px]:divide-line"
                  data-testid="queue-list"
                >
                  <AnimatePresence initial={false}>
                    {rows.map(({ job, hint }, index) => (
                      <JobCard
                        key={job.id}
                        job={job}
                        position={index + 1}
                        isLast={index === jobs.length - 1}
                        copy={copies.get(job.id)}
                        hint={hint}
                        now={now}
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
                          onMove: (places) => moveJob.moveBy(job.id, places),
                          onEditNote: () => setEditingNote(job),
                          onRemove: () => changeJob.remove(job.id),
                        }}
                        sortable={sortable}
                        animateLayout={drag === "idle"}
                      />
                    ))}
                  </AnimatePresence>
                </ol>
              </div>
            </SortableContext>
          </DndContext>
          <JobNoteSheet job={editingNote} onClose={() => setEditingNote(undefined)} />
        </>
      )}
    </AreaPage>
  );
}
