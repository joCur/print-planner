import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link, Outlet, useMatchRoute } from "@tanstack/react-router";
import { CircleCheck, Layers, Lightbulb, LogOut, type LucideIcon, Plus } from "lucide-react";
import { MotionConfig, motion } from "motion/react";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Wordmark } from "./brand.tsx";
import type { Area } from "./celebrate.ts";
import { Button } from "./components/ui/button.tsx";
import { useCountUp } from "./count-up.ts";
import { formatDuration } from "./format.ts";
import { IdeaViewProvider } from "./idea-view.tsx";
import { cn } from "./lib/utils.ts";
import { PrintLoop } from "./print-loop.tsx";
import { queueQuery } from "./projects-client.ts";
import { SignOutFailed, useSignOut } from "./sign-out.tsx";
import { Toasts } from "./toasts.tsx";

const appRoute = getRouteApi("/app");

const areas: {
  to: "/ideas" | "/queue" | "/printed";
  area: Area;
  labelKey: string;
  icon: LucideIcon;
}[] = [
  { to: "/ideas", area: "ideas", labelKey: "nav.ideas", icon: Lightbulb },
  { to: "/queue", area: "queue", labelKey: "nav.queue", icon: Layers },
  { to: "/printed", area: "printed", labelKey: "nav.printed", icon: CircleCheck },
];

const pillTransition = { duration: 0.32, ease: [0.34, 1.56, 0.64, 1] } as const;

// The sidebar's part of the orchestrated first view after sign-in, in milliseconds.
const entranceDelay = { brand: 0, add: 60, nav: 120, navStep: 50, summary: 300, account: 360 };

function delay(ms: number): CSSProperties {
  return { "--delay": ms } as CSSProperties;
}

const countBump = { duration: 0.38, ease: [0.34, 1.56, 0.64, 1] } as const;

// On a collection's page, adding a project puts it into that collection.
function useAddSearch(): { collection?: string } {
  const matchRoute = useMatchRoute();
  const onCollection = matchRoute({ to: "/ideas/collections/$collectionId" });
  return onCollection === false ? {} : { collection: onCollection.collectionId };
}

// The number of jobs waiting or printing, shown on the queue's navigation item once there are any.
function useQueueCount(): number | undefined {
  const { data } = useQuery(queueQuery);
  return data === undefined || data.length === 0 ? undefined : data.length;
}

// Keyed by the count, so every change replays the bump.
function QueueCount({ count, className }: { count: number; className: string }) {
  return (
    <motion.span
      key={count}
      initial={{ scale: 0.5 }}
      animate={{ scale: 1 }}
      transition={countBump}
      className={className}
      data-testid="queue-count"
    >
      {count}
    </motion.span>
  );
}

function Avatar({ email, className }: { email: string; className?: string }) {
  return (
    <span
      className={cn(
        "grid size-[38px] flex-none place-items-center rounded-full bg-surface-2 font-bold font-display text-[15px] text-foreground uppercase leading-none shadow-[inset_0_0_0_1px_var(--pp-line)]",
        className,
      )}
      aria-hidden="true"
    >
      {email.charAt(0)}
    </span>
  );
}

// The whole queue's print time, counting to each new value, and how many prints run right now.
function PlannedTime() {
  const { t } = useTranslation();
  const { data: jobs } = useQuery(queueQuery);
  const totalMinutes = (jobs ?? []).reduce((sum, job) => sum + job.project.totalMinutes, 0);
  const shownMinutes = useCountUp(totalMinutes);
  const printing = (jobs ?? []).filter((job) => job.status === "in_progress").length;
  return (
    <div
      className="grid gap-2.5 rounded-xl bg-card p-4 shadow-[inset_0_0_0_1px_var(--pp-line)] motion-safe:animate-slide-in"
      style={delay(entranceDelay.summary)}
      data-testid="planned-time"
    >
      <span className="font-[650] text-[13px] text-ink-2">{t("summary.title")}</span>
      <span className="font-bold font-display text-[28px] leading-none tracking-[-0.02em]">
        {formatDuration(t, shownMinutes)}
      </span>
      <span className="text-[12.5px] text-ink-3">
        {t("summary.jobs", { count: jobs?.length ?? 0 })}
      </span>
      {printing > 0 ? (
        <span className="inline-flex h-6 items-center gap-1.5 justify-self-start rounded-full bg-accent-soft px-2.5 font-[650] text-[12px] text-accent-text">
          <PrintLoop kind="chip" colors={["currentColor"]} loopKey="summary" className="w-[17px]" />
          {t("summary.printing", { count: printing })}
        </span>
      ) : null}
    </div>
  );
}

function Sidebar({ email }: { email: string }) {
  const { t } = useTranslation();
  const signOut = useSignOut();
  const queueCount = useQueueCount();
  const addSearch = useAddSearch();
  return (
    <aside className="sticky top-0 hidden h-dvh flex-col gap-[22px] self-start overflow-y-auto px-[18px] py-6 lg:flex [&>*]:flex-none">
      <Link
        to="/queue"
        className="self-start rounded-md motion-safe:animate-slide-in"
        style={delay(entranceDelay.brand)}
      >
        <Wordmark />
      </Link>
      <Button
        asChild
        className="motion-safe:animate-slide-in"
        style={delay(entranceDelay.add)}
        data-testid="add-project"
      >
        <Link to="/add" search={addSearch}>
          <Plus aria-hidden="true" />
          {t("nav.addProject")}
        </Link>
      </Button>
      <nav aria-label={t("nav.label")} className="grid gap-0.5">
        {areas.map((area, index) => (
          <Link
            key={area.to}
            to={area.to}
            data-nav-area={area.area}
            className="group relative flex h-[42px] items-center gap-3 rounded-md px-3 font-semibold text-ink-2 transition-colors duration-200 hover:text-foreground aria-[current=page]:text-foreground motion-safe:animate-slide-in"
            style={delay(entranceDelay.nav + index * entranceDelay.navStep)}
          >
            {({ isActive }) => (
              <>
                {isActive ? (
                  <motion.span
                    layoutId="sidebar-pill"
                    transition={pillTransition}
                    className="absolute inset-0 rounded-md bg-surface-2 shadow-[inset_0_0_0_1px_var(--pp-line)]"
                    aria-hidden="true"
                  />
                ) : null}
                <area.icon
                  className="relative size-[18px] stroke-2 group-aria-[current=page]:text-accent-text"
                  aria-hidden="true"
                />
                <span className="relative">{t(area.labelKey)}</span>
                {area.to === "/queue" && queueCount !== undefined ? (
                  <QueueCount
                    count={queueCount}
                    className="relative ml-auto grid h-[22px] min-w-[22px] place-items-center rounded-full bg-accent-soft px-1.5 font-bold text-[12px] text-accent-text"
                  />
                ) : null}
              </>
            )}
          </Link>
        ))}
      </nav>
      <PlannedTime />
      <div
        className="mt-auto grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 motion-safe:animate-slide-in"
        style={delay(entranceDelay.account)}
      >
        <div className="flex items-center gap-1 rounded-lg p-1">
          <Link
            to="/settings"
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 transition-colors duration-200 hover:bg-surface-2 aria-[current=page]:bg-surface-2"
            aria-label={t("account.settings")}
            title={t("account.settings")}
            data-testid="open-settings"
          >
            <Avatar email={email} />
            <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{email}</span>
          </Link>
          <Button
            variant="ghost"
            size="icon"
            disabled={signOut.isPending}
            onClick={() => signOut.mutate()}
            aria-label={t("account.signOut")}
            title={t("account.signOut")}
            data-testid="sign-out"
          >
            <LogOut aria-hidden="true" />
          </Button>
        </div>
        {signOut.isError ? <SignOutFailed /> : null}
      </div>
    </aside>
  );
}

function PhoneHeader({ email }: { email: string }) {
  const { t } = useTranslation();
  return (
    <header className="flex items-center justify-between gap-3 px-4 py-3.5 lg:hidden">
      <Link to="/queue" className="rounded-md">
        <Wordmark />
      </Link>
      <Link
        to="/settings"
        className="rounded-full transition-transform duration-[140ms] ease-pp active:scale-94"
        aria-label={t("account.settings")}
        title={t("account.settings")}
        data-testid="open-settings-phone"
      >
        <Avatar email={email} />
      </Link>
    </header>
  );
}

function TabBar() {
  const { t } = useTranslation();
  const queueCount = useQueueCount();
  const addSearch = useAddSearch();
  return (
    <div className="fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-[440px] gap-2.5 lg:hidden">
      <nav
        aria-label={t("nav.label")}
        className="grid flex-1 grid-cols-3 rounded-[22px] bg-[var(--pp-glass)] p-[5px] shadow-[inset_0_0_0_1px_var(--pp-line-strong),var(--pp-shadow-pop)] backdrop-blur-[18px] backdrop-saturate-140"
      >
        {areas.map((area) => (
          <Link
            key={area.to}
            to={area.to}
            data-nav-area={area.area}
            className="group relative grid justify-items-center gap-px rounded-[17px] px-1 pt-[7px] pb-1.5 font-[650] text-[11.5px] text-ink-2 transition-colors duration-200 aria-[current=page]:text-foreground"
          >
            {({ isActive }) => (
              <>
                {isActive ? (
                  <motion.span
                    layoutId="tab-pill"
                    transition={pillTransition}
                    className="absolute inset-0 rounded-[17px] bg-surface-3"
                    aria-hidden="true"
                  />
                ) : null}
                <span className="relative">
                  <area.icon
                    className="size-[21px] stroke-2 group-aria-[current=page]:text-accent-text"
                    aria-hidden="true"
                  />
                  {area.to === "/queue" && queueCount !== undefined ? (
                    <QueueCount
                      count={queueCount}
                      className="absolute -top-1.5 left-[calc(100%-6px)] grid h-[17px] min-w-[17px] place-items-center rounded-full bg-primary px-1 font-bold text-[10.5px] text-primary-foreground leading-none"
                    />
                  ) : null}
                </span>
                <span className="relative">{t(area.labelKey)}</span>
              </>
            )}
          </Link>
        ))}
      </nav>
      <Link
        to="/add"
        search={addSearch}
        className="grid size-[60px] flex-none place-items-center self-center rounded-[22px] bg-primary text-primary-foreground shadow-[0_10px_28px_-8px_color-mix(in_srgb,var(--pp-accent)_70%,transparent),var(--pp-shadow-pop)] transition-transform duration-[140ms] ease-pp active:scale-94"
        aria-label={t("nav.addProject")}
        title={t("nav.addProject")}
        data-testid="add-project-phone"
      >
        <Plus className="size-[26px] stroke-[2.4]" aria-hidden="true" />
      </Link>
    </div>
  );
}

export function AppShell() {
  const { session } = appRoute.useRouteContext();
  const email = session.user.email;
  // The project form's own save bar takes the bottom of the screen on phones.
  const matchRoute = useMatchRoute();
  const onProjectForm = Boolean(
    matchRoute({ to: "/add" }) ||
      matchRoute({ to: "/import" }) ||
      matchRoute({ to: "/projects/$projectId/edit" }),
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="grid min-h-dvh lg:grid-cols-[260px_minmax(0,1fr)]" data-testid="app-shell">
        <Sidebar email={email} />
        {/* A column, so the page loader can fill the height below the phone header. The tab bar
            floats 12px above the bottom edge and is about 62px tall. */}
        <div
          className={cn(
            "flex min-w-0 flex-col",
            !onProjectForm && "max-lg:[--pp-tab-bar-space:calc(74px+env(safe-area-inset-bottom))]",
          )}
        >
          <PhoneHeader email={email} />
          <IdeaViewProvider>
            <Outlet />
          </IdeaViewProvider>
          {onProjectForm ? null : <TabBar />}
        </div>
      </div>
      <Toasts />
    </MotionConfig>
  );
}
