import type { Job, JobStatusChange } from "@print-planner/contracts";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpToLine,
  Check,
  Ellipsis,
  Play,
  Trash2,
  Undo2,
} from "lucide-react";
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
import { formatDuration } from "./format.ts";
import { cn } from "./lib/utils.ts";
import { ProjectCover } from "./project-cover.tsx";
import { ProjectMeta } from "./project-meta.tsx";
import {
  changeJobStatus,
  projectsKey,
  queueQuery,
  removeJob,
  reorderQueue,
} from "./projects-client.ts";

const cardEase = [0.2, 0.8, 0.2, 1] as const;
const cardExit = { opacity: 0, scale: 0.95, transition: { duration: 0.24, ease: cardEase } };
const cardLayout = { layout: { duration: 0.32, ease: cardEase } };

// One stripe period of the 45-degree tape measured along the strip (18 px × √2), so the moving
// tape repeats without a seam. Set inline because the tape utility's background shorthand would
// otherwise reset it.
const tapeTile = { backgroundSize: "25.5px 100%" } satisfies CSSProperties;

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

function swapped(jobs: Job[], index: number, offset: -1 | 1): Job[] {
  const target = index + offset;
  const job = jobs[index];
  const other = jobs[target];
  if (job === undefined || other === undefined) {
    throw new Error(`Job ${index} cannot move to position ${target} of ${jobs.length}`);
  }
  const next = [...jobs];
  next[index] = other;
  next[target] = job;
  return next;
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
    move: (index: number, offset: -1 | 1) => apply((jobs) => swapped(jobs, index, offset)),
    moveToTop: (index: number) => apply((jobs) => movedToTop(jobs, index)),
    failed: reorder.isError,
  };
}

// A started job changes in place and a done or removed one leaves at once; the server's answer
// then refreshes the queue, Ideas and Printed.
function useChangeJob() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: projectsKey });
  const change = useMutation({
    scope: queueScope,
    mutationFn: changeJobStatus,
    onSettled: refresh,
  });
  const remove = useMutation({ scope: queueScope, mutationFn: removeJob, onSettled: refresh });
  const show = (update: (jobs: Job[]) => Job[]) => {
    void queryClient.cancelQueries({ queryKey: queueQuery.queryKey });
    queryClient.setQueryData(queueQuery.queryKey, (jobs) =>
      jobs === undefined ? jobs : update(jobs),
    );
  };
  return {
    change: (id: string, status: JobStatusChange["status"]) => {
      show((jobs) =>
        status === "done"
          ? jobs.filter((job) => job.id !== id)
          : jobs.map((job) => (job.id === id ? { ...job, status } : job)),
      );
      change.mutate({ id, status });
    },
    remove: (id: string) => {
      show((jobs) => jobs.filter((job) => job.id !== id));
      remove.mutate(id);
    },
    failed: change.isError || remove.isError,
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
            className="mr-1.5 inline-flex h-6 items-center gap-1.5 rounded-full bg-primary px-2.5 font-[650] text-[12px] text-primary-foreground"
            data-testid="queue-job-printing"
          >
            <span
              className="size-[7px] rounded-full bg-current motion-safe:animate-pulse-dot"
              aria-hidden="true"
            />
            {t("queue.printing")}
          </span>
          <Button size="sm" onClick={() => actions.onStatus("done")} data-testid="queue-job-finish">
            <Check aria-hidden="true" />
            {t("queue.finish")}
          </Button>
        </>
      ) : (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => actions.onStatus("in_progress")}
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
        onMarkDone={() => actions.onStatus("done")}
        onNotStarted={() => actions.onStatus("queued")}
        onRemove={actions.onRemove}
      />
    </div>
  );
}

type JobCardActions = {
  onStatus: (status: JobStatusChange["status"]) => void;
  onMoveToTop: () => void;
  onRemove: () => void;
};

function MoveButtons({
  title,
  isFirst,
  isLast,
  onMove,
}: {
  title: string;
  isFirst: boolean;
  isLast: boolean;
  onMove: (offset: -1 | 1) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-none gap-1.5">
      <Button
        variant="secondary"
        size="icon"
        className="size-11 rounded-md bg-surface-3"
        disabled={isFirst}
        onClick={() => onMove(-1)}
        aria-label={t("queue.moveUp", { title })}
        data-testid="queue-move-up"
      >
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button
        variant="secondary"
        size="icon"
        className="size-11 rounded-md bg-surface-3"
        disabled={isLast}
        onClick={() => onMove(1)}
        aria-label={t("queue.moveDown", { title })}
        data-testid="queue-move-down"
      >
        <ArrowDown aria-hidden="true" />
      </Button>
    </div>
  );
}

function JobCard({
  job,
  position,
  copy,
  justStarted,
  actions,
  sorting,
}: {
  job: Job;
  position: number;
  copy: { number: number; count: number } | undefined;
  justStarted: boolean;
  actions: JobCardActions;
  sorting: { isLast: boolean; onMove: (offset: -1 | 1) => void } | undefined;
}) {
  const { t } = useTranslation();
  const { project } = job;
  const printing = job.status === "in_progress" && !sorting;
  return (
    <motion.li
      layout
      exit={cardExit}
      transition={cardLayout}
      className="grid"
      data-testid="queue-job"
      data-job-id={job.id}
      data-status={job.status}
    >
      <div
        className={cn(
          "relative grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3.5 rounded-xl p-3 shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)] transition-[background-color,box-shadow] duration-200 motion-safe:animate-rise min-[720px]:flex min-[720px]:gap-4 min-[720px]:p-3.5",
          sorting ? "bg-surface-2" : "bg-card",
          printing &&
            "bg-[linear-gradient(180deg,color-mix(in_srgb,var(--pp-accent)_7%,var(--pp-surface)),var(--pp-surface)_70%)] shadow-[var(--pp-shadow),inset_0_0_0_1px_color-mix(in_srgb,var(--pp-accent)_45%,transparent)]",
        )}
        style={cardDelay(position - 1)}
      >
        {printing ? (
          <>
            <span
              className="tape absolute inset-x-[18px] top-0 h-1 rounded-b-[4px] motion-safe:animate-tape"
              style={tapeTile}
              aria-hidden="true"
            />
            {justStarted ? (
              <span
                className="pointer-events-none absolute inset-0 rounded-xl motion-safe:animate-flash"
                aria-hidden="true"
              />
            ) : null}
          </>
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
        <div className="col-span-2 flex flex-none justify-end border-line border-t pt-2.5 min-[720px]:border-0 min-[720px]:pt-0">
          {sorting ? (
            <MoveButtons
              title={project.title}
              isFirst={position === 1}
              isLast={sorting.isLast}
              onMove={sorting.onMove}
            />
          ) : (
            <JobActions job={job} isFirst={position === 1} actions={actions} />
          )}
        </div>
      </div>
    </motion.li>
  );
}

export function QueuePage() {
  const { t } = useTranslation();
  const { data: jobs } = useSuspenseQuery(queueQuery);
  const copies = copyNumbers(jobs);
  const totalMinutes = jobs.reduce((sum, job) => sum + job.project.totalMinutes, 0);
  const [sortMode, setSortMode] = useState(false);
  const moveJob = useMoveJob();
  const changeJob = useChangeJob();
  // Only a job started on this visit flashes; jobs already printing on load just show their tape.
  const [startedId, setStartedId] = useState<string>();
  // A single job has nowhere to go, so sorting only exists for two or more.
  const sorting = sortMode && jobs.length > 1;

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
            {jobs.length > 1 ? (
              <Button
                variant={sorting ? "default" : "secondary"}
                size="sm"
                aria-pressed={sorting}
                onClick={() => setSortMode(!sorting)}
                data-testid="queue-sort"
              >
                {sorting ? <Check aria-hidden="true" /> : <ArrowUpDown aria-hidden="true" />}
                {sorting ? t("queue.sortDone") : t("queue.sort")}
              </Button>
            ) : null}
          </div>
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
                    onStatus: (next) => {
                      if (next === "in_progress") {
                        setStartedId(job.id);
                      }
                      changeJob.change(job.id, next);
                    },
                    onMoveToTop: () => moveJob.moveToTop(index),
                    onRemove: () => changeJob.remove(job.id),
                  }}
                  sorting={
                    sorting
                      ? {
                          isLast: index === jobs.length - 1,
                          onMove: (offset) => moveJob.move(index, offset),
                        }
                      : undefined
                  }
                />
              ))}
            </AnimatePresence>
          </ol>
        </>
      )}
    </AreaPage>
  );
}
