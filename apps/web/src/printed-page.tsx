import type { Job } from "@print-planner/contracts";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { Check, Clock, Ellipsis, Repeat, Undo2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { AreaPage } from "./area-page.tsx";
import { coverIn, flyToArea, projectColor } from "./celebrate.ts";
import { Button } from "./components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu.tsx";
import { formatDuration } from "./format.ts";
import { NoteLine } from "./note-line.tsx";
import { ProjectCover } from "./project-cover.tsx";
import { ProjectLink } from "./project-link.tsx";
import {
  changeJobStatus,
  printedQuery,
  projectsKey,
  queueProject,
  removeJobs,
} from "./projects-client.ts";
import { useUndoToast } from "./toasts.tsx";

const rowEase = [0.2, 0.8, 0.2, 1] as const;
const rowExit = { opacity: 0, scale: 0.95, transition: { duration: 0.24, ease: rowEase } };
const rowLayout = { layout: { duration: 0.32, ease: rowEase } };

const statsDelay = { "--delay": 60 } as CSSProperties;
const rowStagger = { first: 110, step: 45, cappedAfter: 8 };

function rowDelay(index: number): CSSProperties {
  return {
    "--delay": rowStagger.first + Math.min(index, rowStagger.cappedAfter) * rowStagger.step,
  } as CSSProperties;
}

function completedAt(job: Job): Date {
  if (job.completedAt === null) {
    throw new Error(`Printed job ${job.id} has no completion date`);
  }
  return new Date(job.completedAt);
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

// Weeks start on Monday, as in ISO 8601.
function startOfWeek(date: Date): Date {
  const day = startOfDay(date);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}

type Group = { label: string; jobs: Job[] };

// Jobs arrive newest first, so each group is one run of consecutive jobs: today, the rest of this
// week, then one group per month.
function groupByCompletion(jobs: Job[], now: Date, t: TFunction, language: string): Group[] {
  const today = startOfDay(now);
  const week = startOfWeek(now);
  const month = new Intl.DateTimeFormat(language, { month: "long", year: "numeric" });
  const groups: Group[] = [];
  for (const job of jobs) {
    const completed = completedAt(job);
    const label =
      completed >= today
        ? t("printed.today")
        : completed >= week
          ? t("printed.thisWeek")
          : month.format(completed);
    const last = groups.at(-1);
    if (last?.label === label) {
      last.jobs.push(job);
    } else {
      groups.push({ label, jobs: [job] });
    }
  }
  return groups;
}

function CompletionTime({ job, now }: { job: Job; now: Date }) {
  const { t, i18n } = useTranslation();
  const completed = completedAt(job);
  const time = new Intl.DateTimeFormat(i18n.language, { hour: "2-digit", minute: "2-digit" });
  const dateAndTime = new Intl.DateTimeFormat(i18n.language, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <time dateTime={completed.toISOString()} data-testid="printed-job-completed">
      {completed >= startOfDay(now)
        ? t("printed.completedToday", { time: time.format(completed) })
        : dateAndTime.format(completed)}
    </time>
  );
}

function coverOf(jobId: string): Element | null {
  return coverIn(document.querySelector(`[data-job-id="${jobId}"]`));
}

// A misprint leaves Printed at once; the server's answer then refreshes Printed and the queue.
// Printing again leaves the row where it is, so only the queue and its count change.
function usePrintedActions() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const showUndo = useUndoToast();
  const refresh = () => queryClient.invalidateQueries({ queryKey: projectsKey });
  const sendBack = useMutation({
    mutationFn: (id: string) => changeJobStatus({ id, status: "queued" }),
    onSuccess: (_job, id) =>
      showUndo(t("printed.toast.sentBack"), () => changeJobStatus({ id, status: "done" })),
    onSettled: refresh,
  });
  const printAgain = useMutation({
    // Printing again is a new print, perhaps for someone else, so it starts without a note.
    mutationFn: (job: Job) => queueProject({ id: job.project.id, quantity: 1, note: null }),
    onSuccess: (jobs) =>
      showUndo(t("printed.toast.queuedAgain"), () => removeJobs(jobs.map((job) => job.id))),
    onSettled: refresh,
  });
  return {
    sendBack: (job: Job) => {
      const { id } = job;
      flyToArea(coverOf(id), "queue", projectColor(job.project.filaments));
      void queryClient.cancelQueries({ queryKey: printedQuery.queryKey });
      queryClient.setQueryData(printedQuery.queryKey, (jobs) =>
        jobs?.filter((job) => job.id !== id),
      );
      sendBack.mutate(id);
    },
    printAgain: (job: Job) =>
      printAgain.mutate(job, {
        onSuccess: () => flyToArea(coverOf(job.id), "queue", projectColor(job.project.filaments)),
      }),
    // The button of the row printed again last confirms it until another row is printed again.
    queuedAgainId: printAgain.isSuccess ? printAgain.variables.id : undefined,
    pendingId: printAgain.isPending ? printAgain.variables.id : undefined,
    failed: sendBack.isError || printAgain.isError,
  };
}

type RowActions = {
  queuedAgain: boolean;
  pending: boolean;
  onPrintAgain: () => void;
  onSendBack: () => void;
};

function PrintedRow({
  job,
  now,
  index,
  actions,
}: {
  job: Job;
  now: Date;
  index: number;
  actions: RowActions;
}) {
  const { t } = useTranslation();
  const { project } = job;
  return (
    <motion.li
      layout
      exit={rowExit}
      transition={rowLayout}
      className="grid"
      data-testid="printed-job"
      data-job-id={job.id}
    >
      <div
        className="relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg bg-card py-2.5 pr-2.5 pl-3 shadow-[inset_0_0_0_1px_var(--pp-line)] transition-colors duration-200 hover:bg-surface-2 motion-safe:animate-rise"
        style={rowDelay(index)}
        data-project-card=""
      >
        <span className="relative">
          <ProjectCover project={project} className="size-[42px] rounded-[11px]" />
          <span
            className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-ok text-white shadow-[0_0_0_2px_var(--pp-surface)]"
            aria-hidden="true"
          >
            <Check className="size-[11px] stroke-3" />
          </span>
        </span>
        <div className="grid min-w-0 gap-0.5">
          <h3
            className="m-0 truncate font-[650] text-[15px] leading-snug"
            data-testid="printed-job-title"
          >
            <ProjectLink projectId={project.id} className="after:rounded-lg">
              {project.title}
            </ProjectLink>
          </h3>
          <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">
            <CompletionTime job={job} now={now} />
            {project.plates.length > 0 ? (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5 text-ink-3" aria-hidden="true" />
                {formatDuration(t, project.totalMinutes)}
              </span>
            ) : null}
          </p>
          {job.note === null ? null : (
            <NoteLine note={job.note} lines="two" className="mt-0.5" testId="printed-job-note" />
          )}
        </div>
        <div className="relative z-[1] flex items-center gap-1">
          <Button
            variant="tint"
            size="sm"
            disabled={actions.pending}
            onClick={actions.onPrintAgain}
            aria-label={t("printed.printAgainLabel", { title: project.title })}
            data-testid="printed-job-print-again"
            data-queued={actions.queuedAgain}
          >
            {actions.queuedAgain ? <Check aria-hidden="true" /> : <Repeat aria-hidden="true" />}
            {/* Phones show the icon only. */}
            <span className="max-[559px]:sr-only">
              {actions.queuedAgain ? t("printed.queuedAgain") : t("printed.printAgain")}
            </span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("printed.menu", { title: project.title })}
                data-testid="printed-job-menu"
              >
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={actions.onSendBack} data-testid="printed-job-send-back">
                <Undo2 aria-hidden="true" />
                {t("printed.sendBack")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </motion.li>
  );
}

export function PrintedPage() {
  const { t, i18n } = useTranslation();
  const { data: jobs } = useSuspenseQuery(printedQuery);
  const actions = usePrintedActions();
  const now = new Date();
  let index = 0;

  return (
    <AreaPage area="printed">
      {jobs.length === 0 ? undefined : (
        <>
          <p
            className="-mt-3.5 mb-5 text-[14px] text-ink-2 motion-safe:animate-rise"
            style={statsDelay}
            data-testid="printed-stats"
          >
            {t("printed.stats", { count: jobs.length })}
          </p>
          {actions.failed ? (
            <p role="alert" className="m-0 mb-3 font-semibold text-[13px] text-destructive">
              {t("printed.actionFailed")}
            </p>
          ) : null}
          <div data-testid="printed-list">
            {groupByCompletion(jobs, now, t, i18n.language).map((group) => (
              <section key={group.label} className="mb-[22px] grid gap-2">
                <h2
                  className="m-0 mb-0.5 ml-1 font-[650] text-[13px] text-ink-3 uppercase leading-tight tracking-[0.07em] motion-safe:animate-rise"
                  style={rowDelay(index)}
                >
                  {group.label}
                </h2>
                <ul className="m-0 grid list-none gap-2 p-0">
                  <AnimatePresence initial={false}>
                    {group.jobs.map((job) => {
                      index += 1;
                      return (
                        <PrintedRow
                          key={job.id}
                          job={job}
                          now={now}
                          index={index}
                          actions={{
                            queuedAgain: actions.queuedAgainId === job.id,
                            pending: actions.pendingId === job.id,
                            onPrintAgain: () => actions.printAgain(job),
                            onSendBack: () => actions.sendBack(job),
                          }}
                        />
                      );
                    })}
                  </AnimatePresence>
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </AreaPage>
  );
}
