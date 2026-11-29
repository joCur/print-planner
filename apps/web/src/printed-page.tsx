import type { Job } from "@print-planner/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { Check, Clock } from "lucide-react";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { AreaPage } from "./area-page.tsx";
import { formatDuration } from "./format.ts";
import { PlaceholderCover } from "./project-cover.tsx";
import { printedQuery } from "./projects-client.ts";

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

function PrintedRow({ job, now, index }: { job: Job; now: Date; index: number }) {
  const { t } = useTranslation();
  const { project } = job;
  return (
    <li
      className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg bg-card py-2.5 pr-2.5 pl-3 shadow-[inset_0_0_0_1px_var(--pp-line)] motion-safe:animate-rise"
      style={rowDelay(index)}
      data-testid="printed-job"
      data-job-id={job.id}
    >
      <span className="relative">
        <PlaceholderCover
          title={project.title}
          color={project.filaments[0]?.color}
          className="size-[42px] rounded-[11px] text-[17px]"
        />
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
          {project.title}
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
      </div>
    </li>
  );
}

export function PrintedPage() {
  const { t, i18n } = useTranslation();
  const { data: jobs } = useSuspenseQuery(printedQuery);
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
                  {group.jobs.map((job) => {
                    index += 1;
                    return <PrintedRow key={job.id} job={job} now={now} index={index} />;
                  })}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </AreaPage>
  );
}
