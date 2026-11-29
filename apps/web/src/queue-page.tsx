import type { Job } from "@print-planner/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { AreaPage } from "./area-page.tsx";
import { formatDuration } from "./format.ts";
import { PlaceholderCover } from "./project-cover.tsx";
import { ProjectMeta } from "./project-meta.tsx";
import { queueQuery } from "./projects-client.ts";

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

function JobCard({
  job,
  position,
  copy,
}: {
  job: Job;
  position: number;
  copy: { number: number; count: number } | undefined;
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
        className="flex items-center gap-3.5 rounded-xl bg-card p-3 shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)] motion-safe:animate-rise min-[720px]:gap-4 min-[720px]:p-3.5"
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
      </div>
    </motion.li>
  );
}

export function QueuePage() {
  const { t } = useTranslation();
  const { data: jobs } = useSuspenseQuery(queueQuery);
  const copies = copyNumbers(jobs);
  const totalMinutes = jobs.reduce((sum, job) => sum + job.project.totalMinutes, 0);

  return (
    <AreaPage area="queue">
      {jobs.length === 0 ? undefined : (
        <>
          <p
            className="m-0 -mt-3.5 mb-5 text-[14px] text-ink-2 motion-safe:animate-rise"
            style={statsDelay}
            data-testid="queue-stats"
          >
            {t("queue.stats", { count: jobs.length, duration: formatDuration(t, totalMinutes) })}
          </p>
          <ol className="m-0 grid list-none gap-2.5 p-0" data-testid="queue-list">
            <AnimatePresence initial={false}>
              {jobs.map((job, index) => (
                <JobCard key={job.id} job={job} position={index + 1} copy={copies.get(job.id)} />
              ))}
            </AnimatePresence>
          </ol>
        </>
      )}
    </AreaPage>
  );
}
