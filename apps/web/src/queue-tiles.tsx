import type { Job } from "@print-planner/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { ArrowRight } from "lucide-react";
import { type CSSProperties, Fragment, type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./components/ui/button.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./components/ui/sheet.tsx";
import { formatDuration, formatGrams } from "./format.ts";
import { cn } from "./lib/utils.ts";
import { printedQuery } from "./projects-client.ts";

const minute = 60_000;
const historyDays = 7;
const filamentsOnTile = 4;
const laterJobs = 3;

const tilesDelay = { "--delay": 80 } as CSSProperties;

// Finish times are counted from now, so they move on while the page stays open.
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), minute);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function after(now: Date, minutes: number): Date {
  return new Date(now.getTime() + minutes * minute);
}

function daysFrom(now: Date, date: Date): number {
  return Math.round((startOfDay(date).getTime() - startOfDay(now).getTime()) / (24 * 60 * minute));
}

function formatFinish(t: TFunction, language: string, now: Date, date: Date): string {
  const time = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }).format(
    date,
  );
  const days = daysFrom(now, date);
  if (days === 0) {
    return t("queueTiles.when.today", { time });
  }
  if (days === 1) {
    return t("queueTiles.when.tomorrow", { time });
  }
  const day = new Intl.DateTimeFormat(
    language,
    days < 7 ? { weekday: "short" } : { day: "numeric", month: "short" },
  ).format(date);
  return t("queueTiles.when.later", { day, time });
}

export function FinishTime({
  now,
  minutes,
  timeOnlyToday,
  testId,
}: {
  now: Date;
  minutes: number;
  timeOnlyToday?: boolean;
  testId: string;
}) {
  const { t, i18n } = useTranslation();
  const date = after(now, minutes);
  const text =
    timeOnlyToday && daysFrom(now, date) === 0
      ? new Intl.DateTimeFormat(i18n.language, { hour: "2-digit", minute: "2-digit" }).format(date)
      : formatFinish(t, i18n.language, now, date);
  return (
    <time dateTime={date.toISOString()} data-testid={testId}>
      {text}
    </time>
  );
}

type PrintedDay = { start: Date; minutes: number };

// Printed time per local day, oldest first and today last, from the estimates of the jobs
// completed that day.
function printedPerDay(printed: Job[], now: Date): PrintedDay[] {
  const today = startOfDay(now);
  const days = Array.from({ length: historyDays }, (_, index) => ({
    start: addDays(today, index - historyDays + 1),
    minutes: 0,
  }));
  for (const job of printed) {
    if (job.completedAt === null) {
      throw new Error(`Printed job ${job.id} has no completion date`);
    }
    // Older jobs fall before the first day and are not counted.
    const day = days[historyDays - 1 + daysFrom(now, new Date(job.completedAt))];
    if (day !== undefined) {
      day.minutes += job.project.totalMinutes;
    }
  }
  return days;
}

type FilamentNeed = {
  type: string;
  color: string;
  grams: number;
  projects: { id: string; title: string; jobs: number }[];
};

// One filament is one type in one colour; each open job needs its project's grams once.
function filamentNeeds(jobs: Job[]): FilamentNeed[] {
  const needs = new Map<string, FilamentNeed>();
  for (const job of jobs) {
    for (const filament of job.project.filaments) {
      const key = `${filament.type}\n${filament.color.toLowerCase()}`;
      const need = needs.get(key) ?? {
        type: filament.type,
        color: filament.color.toLowerCase(),
        grams: 0,
        projects: [],
      };
      need.grams += filament.grams;
      const project = need.projects.find((entry) => entry.id === job.project.id);
      if (project) {
        project.jobs += 1;
      } else {
        need.projects.push({ id: job.project.id, title: job.project.title, jobs: 1 });
      }
      needs.set(key, need);
    }
  }
  return [...needs.values()].sort((a, b) => b.grams - a.grams);
}

function Tile({
  className,
  testId,
  children,
}: {
  className?: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "grid min-w-0 content-start gap-1 rounded-lg bg-card px-[18px] py-4 shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)]",
        className,
      )}
      data-testid={testId}
    >
      {children}
    </section>
  );
}

function TileLabel({ children }: { children: ReactNode }) {
  return <h2 className="m-0 font-[650] text-[13px] text-ink-2 leading-5">{children}</h2>;
}

const tileValue = "font-bold font-display text-[28px] leading-[31px] tracking-[-0.02em]";
const tileNote = "text-[13px] text-ink-3 leading-5 [overflow-wrap:anywhere]";

function AllDoneTile({ jobs, printed, now }: { jobs: Job[]; printed: Job[]; now: Date }) {
  const { t, i18n } = useTranslation();
  const total = jobs.reduce((sum, job) => sum + job.project.totalMinutes, 0);
  const days = printedPerDay(printed, now);
  const highest = Math.max(1, ...days.map((day) => day.minutes));
  const week = days.reduce((sum, day) => sum + day.minutes, 0);
  const weekday = new Intl.DateTimeFormat(i18n.language, { weekday: "short" });
  return (
    <Tile
      testId="tile-all-done"
      className="bg-[linear-gradient(140deg,color-mix(in_srgb,var(--pp-accent)_20%,var(--pp-surface)),var(--pp-surface)_70%)] shadow-[var(--pp-shadow),inset_0_0_0_1.5px_color-mix(in_srgb,var(--pp-accent)_45%,transparent)]"
    >
      <TileLabel>{t("queueTiles.allDone.label")}</TileLabel>
      <span className={tileValue}>
        <FinishTime now={now} minutes={total} testId="tile-all-done-time" />
      </span>
      <span className={tileNote}>
        <b className="text-ink-2" data-testid="tile-all-done-total" data-minutes={total}>
          {formatDuration(t, total)}
        </b>{" "}
        {t("queueTiles.allDone.backToBack")}
      </span>
      <div className="mt-2.5 grid h-10 grid-cols-7 items-end gap-1" aria-hidden="true">
        {days.map((day, index) => (
          <i
            key={day.start.toISOString()}
            className={cn(
              "block origin-bottom rounded-[4px] motion-safe:animate-bar-up",
              day.minutes === 0
                ? "bg-surface-3"
                : index === days.length - 1
                  ? "bg-[var(--pp-accent)]"
                  : "bg-[color-mix(in_srgb,var(--pp-accent)_70%,transparent)]",
            )}
            style={
              {
                height: `${Math.max(8, Math.round((day.minutes / highest) * 100))}%`,
                "--delay": 200 + index * 50,
              } as CSSProperties
            }
            title={formatDuration(t, day.minutes)}
            data-testid="tile-history-day"
            data-day={day.start.toISOString()}
            data-minutes={day.minutes}
            data-today={index === days.length - 1}
          />
        ))}
      </div>
      <div
        className="mt-1 grid grid-cols-7 gap-1 text-center text-[11px] text-ink-3 leading-4"
        aria-hidden="true"
      >
        {days.map((day) => (
          <span key={day.start.toISOString()}>{weekday.format(day.start)}</span>
        ))}
      </div>
      <span className={tileNote} data-testid="tile-history-total" data-minutes={week}>
        {t("queueTiles.allDone.printedWeek", { duration: formatDuration(t, week) })}
      </span>
    </Tile>
  );
}

function NextTile({ jobs, now }: { jobs: Job[]; now: Date }) {
  const { t } = useTranslation();
  const running = jobs.filter((job) => job.status === "in_progress");
  // Of several running prints, the shortest finishes first; ties keep queue order.
  const next = running.reduce<Job | undefined>(
    (first, job) =>
      first === undefined || job.project.totalMinutes < first.project.totalMinutes ? job : first,
    undefined,
  );
  const first = next ?? jobs[0];
  if (first === undefined) {
    throw new Error("The overview tiles need at least one job");
  }
  let elapsed = 0;
  const finishes = jobs.map((job) => {
    elapsed += job.project.totalMinutes;
    return { job, minutes: elapsed };
  });
  const later = finishes.filter((entry) => entry.job.id !== first.id).slice(0, laterJobs);
  return (
    <Tile testId="tile-next">
      <TileLabel>{next ? t("queueTiles.next.label") : t("queueTiles.next.upNext")}</TileLabel>
      <span className={tileValue}>
        {next ? (
          <FinishTime
            now={now}
            minutes={next.project.totalMinutes}
            timeOnlyToday
            testId="tile-next-time"
          />
        ) : (
          <span data-testid="tile-next-duration" data-minutes={first.project.totalMinutes}>
            {formatDuration(t, first.project.totalMinutes)}
          </span>
        )}
      </span>
      <span className={tileNote} data-testid="tile-next-title">
        {first.project.title}
      </span>
      {running.length > 1 ? (
        <span className={tileNote} data-testid="tile-next-running" data-count={running.length}>
          {t("queueTiles.next.running", { count: running.length })}
        </span>
      ) : null}
      {later.length > 0 ? (
        <div className="mt-3 grid gap-1.5 border-line border-t pt-3">
          <TileLabel>{t("queueTiles.next.after")}</TileLabel>
          <ol className="m-0 grid list-none gap-1.5 p-0">
            {later.map(({ job, minutes }) => (
              <li
                key={job.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-2.5 text-[13px] leading-5"
                data-testid="tile-later-job"
              >
                <span className="truncate text-ink-2" data-testid="tile-later-title">
                  {job.project.title}
                </span>
                <b className="font-[650]">
                  <FinishTime now={now} minutes={minutes} testId="tile-later-time" />
                </b>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </Tile>
  );
}

function FilamentRow({
  need,
  index,
  highest,
  withProjects,
}: {
  need: FilamentNeed;
  index: number;
  highest: number;
  withProjects?: boolean;
}) {
  const { t, i18n } = useTranslation();
  return (
    <li
      className={cn(
        "grid grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1",
        withProjects ? "text-[14px] leading-5" : "text-[13px] leading-5",
      )}
      data-testid="filament-need"
      data-type={need.type}
      data-color={need.color}
      data-grams={need.grams}
    >
      <span
        className="size-3.5 rounded-full shadow-[inset_0_0_0_1px_var(--pp-line-strong)]"
        style={{ background: need.color }}
        aria-hidden="true"
      />
      <span className="truncate">
        {need.type}
        {withProjects ? (
          <code className="ml-1 font-medium font-sans text-[11.5px] text-ink-3 uppercase">
            {need.color}
          </code>
        ) : null}
      </span>
      <span className="font-[650] text-ink-2">{formatGrams(t, i18n.language, need.grams)}</span>
      <span className="col-span-2 col-start-2 h-[5px] overflow-hidden rounded-[3px] bg-surface-2">
        <i
          className="block h-full origin-left rounded-[3px] shadow-[inset_0_0_0_1px_var(--pp-line-strong)] motion-safe:animate-grow"
          style={
            {
              width: `${Math.max(6, Math.round((need.grams / highest) * 100))}%`,
              background: need.color,
              "--delay": 200 + index * 60,
            } as CSSProperties
          }
        />
      </span>
      {withProjects ? (
        <span className="col-span-2 col-start-2 text-[12px] text-ink-3 leading-4">
          {need.projects.map((project, position) => (
            <Fragment key={project.id}>
              {position > 0 ? ", " : null}
              <span data-testid="filament-need-project" data-jobs={project.jobs}>
                {project.jobs > 1
                  ? t("queueTiles.filaments.projectTimes", {
                      title: project.title,
                      count: project.jobs,
                    })
                  : project.title}
              </span>
            </Fragment>
          ))}
        </span>
      ) : null}
    </li>
  );
}

function FilamentTile({ jobs }: { jobs: Job[] }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const needs = filamentNeeds(jobs);
  const highest = Math.max(1, ...needs.map((need) => need.grams));
  const total = needs.reduce((sum, need) => sum + need.grams, 0);
  const label = <TileLabel>{t("queueTiles.filaments.label")}</TileLabel>;
  if (needs.length === 0) {
    return (
      <Tile testId="tile-filaments">
        {label}
        <span className={tileNote}>{t("queueTiles.filaments.none")}</span>
      </Tile>
    );
  }
  const totalText = formatGrams(t, i18n.language, total);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <button
        type="button"
        className="group grid min-w-0 cursor-pointer content-start gap-1 rounded-lg border-0 bg-card px-[18px] py-4 text-left text-inherit shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)] transition-[transform,background-color] duration-200 ease-pp hover:bg-surface-2 active:scale-[0.98]"
        onClick={() => setOpen(true)}
        data-testid="tile-filaments"
      >
        {label}
        <ul className="m-0 mt-1.5 grid list-none gap-2 p-0">
          {needs.slice(0, filamentsOnTile).map((need, index) => (
            <FilamentRow
              key={`${need.type}-${need.color}`}
              need={need}
              index={index}
              highest={highest}
            />
          ))}
        </ul>
        <span
          className="mt-1.5 text-[12.5px] text-ink-3 leading-5"
          data-testid="tile-filament-total"
          data-grams={total}
        >
          {t("queueTiles.filaments.total", { weight: totalText })}
        </span>
        <span className="inline-flex items-center gap-1 font-[650] text-[12.5px] text-accent-text leading-5">
          {needs.length > filamentsOnTile
            ? t("queueTiles.filaments.showAll", { count: needs.length })
            : t("queueTiles.filaments.details")}
          <ArrowRight
            className="size-3.5 transition-transform duration-200 ease-pp group-hover:translate-x-[3px]"
            aria-hidden="true"
          />
        </span>
      </button>
      <SheetContent className="max-h-[88vh] overflow-y-auto" data-testid="filament-sheet">
        <div className="grid gap-1">
          <SheetTitle>{t("queueTiles.filaments.label")}</SheetTitle>
          <SheetDescription className="mt-0 whitespace-normal text-[14px] text-ink-2">
            {t("queueTiles.filaments.summary", {
              filaments: t("queueTiles.filaments.count", { count: needs.length }),
              weight: totalText,
              jobs: t("queueTiles.filaments.forJobs", { count: jobs.length }),
            })}
          </SheetDescription>
        </div>
        <ul className="m-0 grid list-none gap-3.5 p-0">
          {needs.map((need, index) => (
            <FilamentRow
              key={`${need.type}-${need.color}`}
              need={need}
              index={index}
              highest={highest}
              withProjects
            />
          ))}
        </ul>
        <Button
          variant="secondary"
          size="lg"
          onClick={() => setOpen(false)}
          data-testid="filament-sheet-close"
        >
          {t("queueTiles.filaments.close")}
        </Button>
      </SheetContent>
    </Sheet>
  );
}

// The overview above the queue: when everything is done, what finishes next, and the filament
// to have at hand. On phones the tiles stack, so nothing scrolls sideways.
export function QueueTiles({ jobs, now }: { jobs: Job[]; now: Date }) {
  const { data: printed } = useSuspenseQuery(printedQuery);
  return (
    <div
      className="mb-[18px] grid gap-3 motion-safe:animate-rise min-[900px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]"
      style={tilesDelay}
      data-testid="queue-tiles"
    >
      <AllDoneTile jobs={jobs} printed={printed} now={now} />
      <NextTile jobs={jobs} now={now} />
      <FilamentTile jobs={jobs} />
    </div>
  );
}
