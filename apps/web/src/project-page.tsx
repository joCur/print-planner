import type { ProjectDetail, ProjectJob } from "@print-planner/contracts";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Box,
  Clock,
  Download,
  Ellipsis,
  ExternalLink,
  ListPlus,
  Pencil,
  SearchX,
  Trash2,
  Weight,
} from "lucide-react";
import { type CSSProperties, type ReactNode, Suspense, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  type BambuStudioPlatform,
  bambuStudioLink,
  bambuStudioPlatform,
  makerWorldProfileLink,
} from "./bambu-studio.ts";
import type { Area } from "./celebrate.ts";
import { Button } from "./components/ui/button.tsx";
import { Card } from "./components/ui/card.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu.tsx";
import { DeleteProjectSheet } from "./delete-project-sheet.tsx";
import { formatDuration, formatGrams } from "./format.ts";
import { cn } from "./lib/utils.ts";
import { NoteLine } from "./note-line.tsx";
import { PrintLoop } from "./print-loop.tsx";
import { ProjectCover } from "./project-cover.tsx";
import { coverMorphClass } from "./project-link.tsx";
import { ProjectMeta } from "./project-meta.tsx";
import {
  attachThreemf,
  projectQuery,
  projectsKey,
  threemfHref,
  threemfLinkQuery,
} from "./projects-client.ts";
import { QueueProjectSheet } from "./queue-project-sheet.tsx";
import { ThreemfPicker } from "./threemf-picker.tsx";

const projectRoute = getRouteApi("/app/projects/$projectId");

const areaPaths = {
  ideas: "/ideas",
  queue: "/queue",
  printed: "/printed",
} as const satisfies Record<Area, string>;

// A project is listed where its jobs are: in the queue while one still waits or prints, in Printed
// once every job is done, and in Ideas while it has none.
function areaOf(jobs: ProjectJob[]): Area {
  if (jobs.some((job) => job.status !== "done")) {
    return "queue";
  }
  return jobs.length > 0 ? "printed" : "ideas";
}

function delay(ms: number): CSSProperties {
  return { "--delay": ms } as CSSProperties;
}

// The page rises in reading order: back link, hero, then the sections one after another.
const entranceDelay = { hero: 60, sections: 120, sectionStep: 60, plateBars: 200, plateStep: 90 };

const pageClass =
  "w-full max-w-[920px] px-4 pt-2 pb-[150px] lg:mx-auto lg:max-w-(--pp-page-width) lg:px-10 lg:pt-9 lg:pb-16";

const chipTones = {
  neutral: "bg-surface-2 text-ink-2",
  accent: "bg-accent-soft text-accent-text",
  ok: "bg-ok-soft text-ok",
};

function Chip({
  tone,
  count,
  children,
  testId,
}: {
  tone: keyof typeof chipTones;
  count?: number;
  children: ReactNode;
  testId: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 font-[650] text-[12px]",
        chipTones[tone],
      )}
      data-testid={testId}
      data-count={count}
    >
      {children}
    </span>
  );
}

function PrintingChip({ jobId, testId }: { jobId: string; testId: string }) {
  const { t } = useTranslation();
  return (
    <Chip tone="accent" testId={testId}>
      <PrintLoop
        kind="chip"
        colors={["currentColor"]}
        loopKey={`job-${jobId}`}
        className="w-[17px]"
      />
      {t("queue.printing")}
    </Chip>
  );
}

function StatusChips({ project }: { project: ProjectDetail }) {
  const { t } = useTranslation();
  const printing = project.jobs.find((job) => job.status === "in_progress");
  const waiting = project.jobs.filter((job) => job.status === "queued").length;
  const done = project.jobs.filter((job) => job.status === "done").length;
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="project-chips">
      <Chip tone="neutral" testId="project-chip-source">
        {t(`project.source.${project.source}`)}
      </Chip>
      {printing === undefined ? null : (
        <PrintingChip jobId={printing.id} testId="project-chip-printing" />
      )}
      {waiting > 0 ? (
        <Chip tone="accent" count={waiting} testId="project-chip-waiting">
          {t("projectPage.chips.waiting", { count: waiting })}
        </Chip>
      ) : null}
      {done > 0 ? (
        <Chip tone="ok" count={done} testId="project-chip-printed">
          {t("projectPage.chips.printed", { count: done })}
        </Chip>
      ) : null}
      {project.jobs.length === 0 ? (
        <Chip tone="neutral" testId="project-chip-idea">
          {t("projectPage.chips.idea")}
        </Chip>
      ) : null}
    </div>
  );
}

function ThreemfInBambuStudio({
  projectId,
  fileName,
  platform,
  label,
}: {
  projectId: string;
  fileName: string;
  platform: BambuStudioPlatform;
  label: string;
}) {
  const { data } = useSuspenseQuery(threemfLinkQuery(projectId));
  // Bambu Studio runs on this computer, so it reaches the app at the address the browser uses.
  const downloadUrl = new URL(data.path, window.location.origin).href;
  return (
    <Button variant="secondary" asChild>
      <a
        href={bambuStudioLink(platform, downloadUrl, fileName)}
        data-testid="project-bambu-studio"
        data-target="threemf"
      >
        <Box aria-hidden="true" />
        {label}
      </a>
    </Button>
  );
}

// Bambu Studio opens the attached 3MF itself. Without one, an imported project's MakerWorld page
// offers its own button for the chosen profile; a manual project has nothing to open.
function BambuStudioButton({ project }: { project: ProjectDetail }) {
  const { t } = useTranslation();
  const platform = bambuStudioPlatform(navigator);
  if (platform === null) {
    return null;
  }
  if (project.threemf !== null) {
    const label = t("projectPage.openInBambuStudio");
    return (
      <Suspense
        fallback={
          <Button variant="secondary" disabled data-testid="project-bambu-studio">
            <Box aria-hidden="true" />
            {label}
          </Button>
        }
      >
        <ThreemfInBambuStudio
          projectId={project.id}
          fileName={project.threemf.name}
          platform={platform}
          label={label}
        />
      </Suspense>
    );
  }
  if (project.source === "makerworld" && project.link !== null && project.external !== null) {
    return (
      <Button variant="secondary" asChild>
        <a
          href={makerWorldProfileLink(project.link, project.external.profileId)}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="project-bambu-studio"
          data-target="makerworld"
        >
          <ExternalLink aria-hidden="true" />
          {t("projectPage.bambuStudioViaMakerWorld")}
        </a>
      </Button>
    );
  }
  return null;
}

function Hero({
  project,
  onQueue,
  onDelete,
}: {
  project: ProjectDetail;
  onQueue: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const editLink = {
    to: "/projects/$projectId/edit",
    params: { projectId: project.id },
    search: { from: "project" },
  } as const;
  return (
    <section className="mb-[22px] grid items-end gap-5 min-[720px]:grid-cols-[230px_minmax(0,1fr)]">
      {/* No entrance motion here: the cover may be growing out of the card that was opened. */}
      <ProjectCover
        project={project}
        className={cn("h-[190px] w-full rounded-[24px] min-[720px]:h-[230px]", coverMorphClass)}
      />
      <div className="grid min-w-0 motion-safe:animate-rise" style={delay(entranceDelay.hero)}>
        <StatusChips project={project} />
        <h1
          className="mt-2.5 mb-2 font-bold font-display text-[34px] leading-[1.05] tracking-[-0.025em] [overflow-wrap:anywhere] lg:text-[42px]"
          data-testid="project-title"
        >
          {project.title}
        </h1>
        <ProjectMeta project={project} timeTestId="project-total-time" />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            onClick={onQueue}
            data-testid="project-queue"
            data-again={project.jobs.length > 0}
          >
            <ListPlus aria-hidden="true" />
            {project.jobs.length > 0 ? t("projectPage.queueAgain") : t("projectPage.queue")}
          </Button>
          <Button variant="secondary" asChild>
            <Link {...editLink} data-testid="project-edit">
              <Pencil aria-hidden="true" />
              {t("project.edit")}
            </Link>
          </Button>
          <BambuStudioButton project={project} />
          {project.link === null ? null : (
            <Button variant="ghost" asChild>
              <a
                href={project.link}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="project-open-link"
              >
                <ExternalLink aria-hidden="true" />
                {project.source === "makerworld"
                  ? t("projectPage.onMakerWorld")
                  : t("project.openLink")}
              </a>
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("project.menu", { title: project.title })}
                data-testid="project-menu"
              >
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => navigate(editLink)} data-testid="project-menu-edit">
                <Pencil aria-hidden="true" />
                {t("project.edit")}
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onSelect={onDelete}
                data-testid="project-delete"
              >
                <Trash2 aria-hidden="true" />
                {t("project.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </section>
  );
}

function Section({
  title,
  aside,
  order,
  testId,
  children,
}: {
  title: string;
  aside?: string | undefined;
  // The section's place in reading order, for the entrance.
  order: number;
  testId: string;
  children: ReactNode;
}) {
  return (
    <Card
      className="grid content-start gap-3 p-[18px] motion-safe:animate-rise lg:p-[22px]"
      style={delay(entranceDelay.sections + order * entranceDelay.sectionStep)}
      data-testid={testId}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="m-0 font-bold font-display text-[19px] leading-tight lg:text-[21px]">
          {title}
        </h2>
        {aside === undefined ? null : <span className="text-[13px] text-ink-3">{aside}</span>}
      </div>
      {children}
    </Card>
  );
}

const rowClass = "border-line border-t py-3 first:border-t-0 first:pt-0.5";

function Empty({ children }: { children: ReactNode }) {
  return <p className="m-0 text-[14px] text-ink-2">{children}</p>;
}

function Plates({ project }: { project: ProjectDetail }) {
  const { t, i18n } = useTranslation();
  const { plates } = project;
  // A plate's bar shows its share of the longest plate; a plate of no time still shows a sliver.
  const longest = Math.max(1, ...plates.map((plate) => plate.estimatedMinutes));
  const grams = plates.reduce((sum, plate) => sum + plate.filamentGrams, 0);
  return (
    <Section
      title={t("projectPage.plates.title")}
      aside={plates.length > 0 ? t("projectPage.plates.order") : undefined}
      order={0}
      testId="project-plates"
    >
      {plates.length === 0 ? (
        <Empty>{t("projectPage.plates.empty")}</Empty>
      ) : (
        <>
          <ol className="m-0 grid list-none p-0">
            {plates.map((plate, index) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: plates have no id of their own and only ever change as a whole.
                key={index}
                className={cn(
                  "grid grid-cols-[30px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2",
                  rowClass,
                )}
                data-testid="project-plate"
                data-minutes={plate.estimatedMinutes}
                data-grams={plate.filamentGrams}
              >
                <span
                  className="grid size-[30px] place-items-center rounded-[9px] bg-surface-2 font-bold font-display text-[13px] text-ink-2"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <span className="font-[650]">
                  {t("projectPage.plates.plate", { number: index + 1 })}
                </span>
                <span className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-[13.5px] text-ink-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="size-3.5 text-ink-3" aria-hidden="true" />
                    {formatDuration(t, plate.estimatedMinutes)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Weight className="size-3.5 text-ink-3" aria-hidden="true" />
                    {formatGrams(t, i18n.language, plate.filamentGrams)}
                  </span>
                </span>
                <span
                  className="col-[2/-1] h-1.5 overflow-hidden rounded-[3px] bg-surface-2"
                  aria-hidden="true"
                >
                  <span
                    className="block h-full origin-left rounded-[3px] bg-primary motion-safe:animate-grow"
                    style={{
                      width: `${Math.max(4, Math.round((plate.estimatedMinutes / longest) * 100))}%`,
                      ...delay(entranceDelay.plateBars + index * entranceDelay.plateStep),
                    }}
                  />
                </span>
              </li>
            ))}
          </ol>
          <p
            className="m-0 mt-1 flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 rounded-md bg-accent-soft px-3.5 py-3 text-[14px]"
            data-testid="project-plates-total"
            data-total-minutes={project.totalMinutes}
            data-total-grams={grams}
          >
            <span className="text-ink-2">{t("projectPage.plates.total")}</span>
            <span className="font-bold font-display text-[16px]">
              {t("projectPage.plates.totalValue", {
                duration: formatDuration(t, project.totalMinutes),
                grams: formatGrams(t, i18n.language, grams),
              })}
            </span>
          </p>
        </>
      )}
    </Section>
  );
}

// Choosing a file attaches it right away; what it changed is told below the picker.
function Threemf({ project }: { project: ProjectDetail }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const attach = useMutation({
    mutationFn: (upload: File) => attachThreemf(project.id, upload),
    onSuccess: async (outcome) => {
      if ("attached" in outcome) {
        await queryClient.invalidateQueries({ queryKey: projectsKey });
      }
    },
  });
  const outcome = attach.isSuccess ? attach.data : undefined;
  const sliced =
    outcome !== undefined && "attached" in outcome ? outcome.attached.sliced : undefined;
  return (
    <Section title={t("threemf.title")} order={1} testId="project-threemf">
      <ThreemfPicker
        file={project.threemf}
        emptyText={t("threemf.none")}
        chooseLabel={project.threemf === null ? t("threemf.attach") : t("threemf.replace")}
        onChoose={(upload) => attach.mutate(upload)}
        failure={outcome !== undefined && "failure" in outcome ? outcome.failure : undefined}
        busy={attach.isPending}
        actions={
          project.threemf === null ? null : (
            <Button variant="ghost" size="sm" asChild>
              <a href={threemfHref(project.id)} download data-testid="threemf-download">
                <Download aria-hidden="true" />
                {t("threemf.download")}
              </a>
            </Button>
          )
        }
      />
      {sliced === undefined ? null : (
        <p
          role="status"
          className="m-0 text-[13.5px] text-ink-2"
          data-testid="threemf-status"
          data-sliced={sliced}
        >
          {sliced ? t("threemf.sliced") : t("threemf.unsliced")}
        </p>
      )}
      {attach.isError ? (
        <span
          role="alert"
          className="font-semibold text-[13px] text-destructive"
          data-testid="threemf-attach-error"
        >
          {t("threemf.errors.failed")}
        </span>
      ) : null}
    </Section>
  );
}

function Notes({ project }: { project: ProjectDetail }) {
  const { t } = useTranslation();
  return (
    <Section title={t("projectPage.notes.title")} order={2} testId="project-notes-section">
      {project.notes === null ? (
        <Empty>
          {t("projectPage.notes.empty")}{" "}
          <Link
            to="/projects/$projectId/edit"
            params={{ projectId: project.id }}
            search={{ from: "project" }}
            className="font-[650] text-accent-text underline-offset-2 hover:underline"
            data-testid="project-add-note"
          >
            {t("projectPage.notes.add")}
          </Link>
        </Empty>
      ) : (
        <p
          className="m-0 whitespace-pre-line text-[15px] [overflow-wrap:anywhere]"
          data-testid="project-notes"
        >
          {project.notes}
        </p>
      )}
    </Section>
  );
}

function Filaments({ project }: { project: ProjectDetail }) {
  const { t, i18n } = useTranslation();
  return (
    <Section title={t("projectPage.filaments.title")} order={3} testId="project-filaments">
      {project.filaments.length === 0 ? (
        <Empty>{t("projectPage.filaments.empty")}</Empty>
      ) : (
        <ul className="m-0 grid list-none p-0">
          {project.filaments.map((filament, index) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: filaments have no id of their own and only ever change as a whole.
              key={index}
              className={cn(
                "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3",
                rowClass,
              )}
              data-testid="project-filament"
              data-grams={filament.grams}
            >
              <span
                className="size-[26px] rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.2)]"
                style={{ background: filament.color }}
                aria-hidden="true"
              />
              <span className="grid min-w-0 gap-0.5">
                <span className="truncate font-[650]" data-testid="project-filament-type">
                  {filament.type}
                </span>
                <span
                  className="text-[12.5px] text-ink-3 uppercase leading-none"
                  data-testid="project-filament-color"
                >
                  {filament.color}
                </span>
              </span>
              {/* Zero grams means the amount was never entered, not that none is needed. */}
              {filament.grams > 0 ? (
                <span className="font-[650] text-[13.5px] text-ink-2">
                  {formatGrams(t, i18n.language, filament.grams)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function completedAt(job: ProjectJob): Date {
  if (job.completedAt === null) {
    throw new Error(`Printed job ${job.id} has no completion date`);
  }
  return new Date(job.completedAt);
}

function placeOf(job: ProjectJob): number {
  if (job.place === null) {
    throw new Error(`Job ${job.id} is in the queue without a place`);
  }
  return job.place;
}

function Jobs({ project }: { project: ProjectDetail }) {
  const { t, i18n } = useTranslation();
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  return (
    <Section title={t("projectPage.jobs.title")} order={4} testId="project-jobs">
      {project.jobs.length === 0 ? (
        <Empty>{t("projectPage.jobs.empty")}</Empty>
      ) : (
        <ul className="m-0 grid list-none p-0">
          {project.jobs.map((job) => (
            <li
              key={job.id}
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 text-[14px]",
                rowClass,
              )}
              data-testid="project-job"
              data-status={job.status}
              data-place={job.place ?? undefined}
            >
              {job.status === "done" ? (
                <>
                  <span>
                    <Trans
                      i18nKey="projectPage.jobs.printedOn"
                      values={{ date: date.format(completedAt(job)) }}
                      components={{
                        time: (
                          <time
                            dateTime={completedAt(job).toISOString()}
                            data-testid="project-job-completed"
                          />
                        ),
                      }}
                    />
                  </span>
                  <Chip tone="ok" testId="project-job-done">
                    {t("projectPage.jobs.done")}
                  </Chip>
                </>
              ) : (
                <>
                  <span>
                    <Trans
                      i18nKey="projectPage.jobs.place"
                      values={{ place: placeOf(job) }}
                      components={{ b: <b className="font-[650]" /> }}
                    />
                  </span>
                  {job.status === "in_progress" ? (
                    <PrintingChip jobId={job.id} testId="project-job-printing" />
                  ) : (
                    <Chip tone="neutral" testId="project-job-waiting">
                      {t("projectPage.jobs.waiting")}
                    </Chip>
                  )}
                </>
              )}
              {job.note === null ? null : (
                <NoteLine
                  note={job.note}
                  lines="all"
                  className="basis-full"
                  testId="project-job-note"
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function ProjectPage() {
  const { t } = useTranslation();
  const { projectId } = projectRoute.useParams();
  const { data: project } = useSuspenseQuery(projectQuery(projectId));
  const navigate = useNavigate();
  const [queuing, setQueuing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const area = areaOf(project.jobs);
  // An idea in a collection is listed there, so its page leads back to the collection.
  const collection = area === "ideas" ? project.collection : null;
  const back =
    collection === null
      ? ({ to: areaPaths[area] } as const)
      : ({
          to: "/ideas/collections/$collectionId",
          params: { collectionId: collection.id },
        } as const);

  return (
    <main className={pageClass} data-testid="project-page">
      <Link
        {...back}
        className="mb-3.5 -ml-1.5 inline-flex items-center gap-1.5 rounded-[10px] py-1.5 pr-2.5 pl-1.5 font-semibold text-[14px] text-ink-2 transition-colors duration-150 hover:bg-surface-2 hover:text-foreground motion-safe:animate-rise"
        aria-label={
          collection === null
            ? t(`projectPage.back.${area}`)
            : t("projectPage.back.collection", { name: collection.name })
        }
        data-testid="project-back"
        data-area={area}
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {collection === null ? t(`nav.${area}`) : collection.name}
      </Link>
      <Hero project={project} onQueue={() => setQueuing(true)} onDelete={() => setDeleting(true)} />
      <div className="grid items-start gap-3.5 min-[900px]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="grid gap-3.5">
          <Plates project={project} />
          <Threemf project={project} />
          <Notes project={project} />
        </div>
        <div className="grid gap-3.5">
          <Filaments project={project} />
          <Jobs project={project} />
        </div>
      </div>
      <QueueProjectSheet
        project={queuing ? project : undefined}
        onClose={() => setQueuing(false)}
      />
      <DeleteProjectSheet
        project={deleting ? project : undefined}
        onClose={() => setDeleting(false)}
        onDeleted={() => navigate(back)}
      />
    </main>
  );
}

export function ProjectNotFound() {
  const { t } = useTranslation();
  return (
    <main className={pageClass} data-testid="project-not-found">
      <div className="grid justify-items-center gap-2.5 rounded-xl border-[1.5px] border-line-strong border-dashed px-5 py-12 text-center motion-safe:animate-rise">
        <span className="grid size-14 place-items-center rounded-[18px] bg-accent-soft text-accent-text">
          <SearchX className="size-[26px] stroke-2" aria-hidden="true" />
        </span>
        <h1 className="m-0 mt-1 font-bold font-display text-xl leading-tight">
          {t("projectPage.notFound.title")}
        </h1>
        <p className="m-0 max-w-[36ch] text-ink-2">{t("projectPage.notFound.text")}</p>
        <Button asChild className="mt-2">
          <Link to="/ideas" data-testid="project-not-found-ideas">
            {t("projectPage.notFound.toIdeas")}
          </Link>
        </Button>
      </div>
    </main>
  );
}
