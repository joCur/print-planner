import type { Job } from "@print-planner/contracts";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ArrowUpDown, Check } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, useState } from "react";
import { useTranslation } from "react-i18next";
import { AreaPage } from "./area-page.tsx";
import { Button } from "./components/ui/button.tsx";
import { formatDuration } from "./format.ts";
import { cn } from "./lib/utils.ts";
import { PlaceholderCover } from "./project-cover.tsx";
import { ProjectMeta } from "./project-meta.tsx";
import { queueQuery, reorderQueue } from "./projects-client.ts";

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

function moved(jobs: Job[], index: number, offset: -1 | 1): Job[] {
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

// Each move shows at once and is saved right away, one request after the other, so the last
// move always wins.
const reorderScope = { id: "queue-order" };

function useMoveJob() {
  const queryClient = useQueryClient();
  const reorder = useMutation({
    mutationKey: [reorderScope.id],
    scope: reorderScope,
    mutationFn: reorderQueue,
    onSuccess: (jobs) => {
      // A later move is already on screen; its own answer arrives after this one.
      if (queryClient.isMutating({ mutationKey: [reorderScope.id] }) === 1) {
        queryClient.setQueryData(queueQuery.queryKey, jobs);
      }
    },
    onError: () => queryClient.invalidateQueries({ queryKey: queueQuery.queryKey }),
  });
  const move = (index: number, offset: -1 | 1) => {
    // Quick taps can come before the next render, so each move starts from the latest order.
    const jobs = queryClient.getQueryData(queueQuery.queryKey);
    if (jobs === undefined) {
      throw new Error("The queue was moved before it was loaded");
    }
    const next = moved(jobs, index, offset);
    void queryClient.cancelQueries({ queryKey: queueQuery.queryKey });
    queryClient.setQueryData(queueQuery.queryKey, next);
    reorder.mutate(next.map((job) => job.id));
  };
  return { move, failed: reorder.isError };
}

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
  sorting,
}: {
  job: Job;
  position: number;
  copy: { number: number; count: number } | undefined;
  sorting: { isLast: boolean; onMove: (offset: -1 | 1) => void } | undefined;
}) {
  const { t } = useTranslation();
  const { project } = job;
  return (
    <motion.li
      layout
      exit={cardExit}
      transition={cardLayout}
      className="grid"
      data-testid="queue-job"
      data-job-id={job.id}
    >
      <div
        className={cn(
          "flex items-center gap-3.5 rounded-xl p-3 shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)] transition-colors duration-200 motion-safe:animate-rise min-[720px]:gap-4 min-[720px]:p-3.5",
          sorting ? "bg-surface-2" : "bg-card",
        )}
        style={cardDelay(position - 1)}
      >
        <span
          className="hidden w-7 flex-none text-center font-bold font-display text-[19px] text-ink-3 min-[720px]:block"
          aria-hidden="true"
        >
          {position}
        </span>
        <PlaceholderCover
          title={project.title}
          color={project.filaments[0]?.color}
          className="size-16 flex-none rounded-[14px] text-[26px]"
        />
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
        {sorting ? (
          <MoveButtons
            title={project.title}
            isFirst={position === 1}
            isLast={sorting.isLast}
            onMove={sorting.onMove}
          />
        ) : null}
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
          <ol className="m-0 grid list-none gap-2.5 p-0" data-testid="queue-list">
            <AnimatePresence initial={false}>
              {jobs.map((job, index) => (
                <JobCard
                  key={job.id}
                  job={job}
                  position={index + 1}
                  copy={copies.get(job.id)}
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
