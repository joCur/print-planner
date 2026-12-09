import type { Project } from "@print-planner/contracts";
import { ArrowDownUp, Clock } from "lucide-react";
import { motion } from "motion/react";
import { createContext, type ReactNode, useContext, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu.tsx";
import { cn } from "./lib/utils.ts";

const timeLimits = [1, 2, 3, 4, 6, 8] as const;
type TimeLimit = (typeof timeLimits)[number];

const ideaSorts = ["newest", "oldest", "shortest", "longest", "title"] as const;
type IdeaSort = (typeof ideaSorts)[number];

// How Ideas and every collection page show their ideas: at most this many hours of printing, in
// this order.
interface IdeaView {
  maxHours: TimeLimit | null;
  sort: IdeaSort;
}

const allNewestFirst: IdeaView = { maxHours: null, sort: "newest" };

const IdeaViewContext = createContext<[IdeaView, (view: IdeaView) => void] | null>(null);

// Holds the choice while the signed-in app is open, so it survives opening an idea and coming
// back; a reload starts with all ideas again.
export function IdeaViewProvider({ children }: { children: ReactNode }) {
  const state = useState(allNewestFirst);
  return <IdeaViewContext value={state}>{children}</IdeaViewContext>;
}

export function useIdeaView(): [IdeaView, (view: IdeaView) => void] {
  const state = useContext(IdeaViewContext);
  if (state === null) {
    throw new Error("useIdeaView needs an IdeaViewProvider above it");
  }
  return state;
}

// A project without plates has no estimate, so it is not known to fit into any time.
function hasEstimate(project: Project): boolean {
  return project.plates.length > 0;
}

function fitsWithin(project: Project, maxHours: number): boolean {
  return hasEstimate(project) && project.totalMinutes <= maxHours * 60;
}

function newestFirst(first: Project, second: Project): number {
  return Date.parse(second.createdAt) - Date.parse(first.createdAt);
}

// Projects without an estimate go last in both directions; they are not short, nor long.
function byPrintTime(direction: 1 | -1) {
  return (first: Project, second: Project) => {
    if (hasEstimate(first) !== hasEstimate(second)) {
      return hasEstimate(first) ? -1 : 1;
    }
    return direction * (first.totalMinutes - second.totalMinutes) || newestFirst(first, second);
  };
}

function sortIdeas(projects: Project[], sort: IdeaSort, language: string): Project[] {
  switch (sort) {
    case "newest":
      return projects.toSorted(newestFirst);
    case "oldest":
      return projects.toSorted((first, second) => newestFirst(second, first));
    case "shortest":
      return projects.toSorted(byPrintTime(1));
    case "longest":
      return projects.toSorted(byPrintTime(-1));
    case "title": {
      const collator = new Intl.Collator(language, { sensitivity: "base", numeric: true });
      return projects.toSorted(
        (first, second) =>
          collator.compare(first.title, second.title) || newestFirst(first, second),
      );
    }
  }
}

// The ideas a page shows for the current choice, out of all it holds.
export function useShownIdeas(projects: Project[]): { shown: Project[]; filtered: boolean } {
  const { i18n } = useTranslation();
  const [{ maxHours, sort }] = useIdeaView();
  const fitting =
    maxHours === null ? projects : projects.filter((project) => fitsWithin(project, maxHours));
  return { shown: sortIdeas(fitting, sort, i18n.language), filtered: maxHours !== null };
}

const thumbTransition = { duration: 0.28, ease: [0.2, 0.8, 0.2, 1] } as const;

function TimeChips({ className }: { className: string }) {
  const { t } = useTranslation();
  const [view, setView] = useIdeaView();
  const labelId = useId();
  const choices: (TimeLimit | null)[] = [null, ...timeLimits];
  return (
    <fieldset
      aria-labelledby={labelId}
      className={cn("m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0", className)}
      data-testid="time-filter"
    >
      <span id={labelId} className="mr-0.5 inline-flex items-center text-ink-2">
        <Clock className="size-4" aria-hidden="true" />
        <span className="sr-only">{t("ideaView.time.label")}</span>
      </span>
      {choices.map((hours) => {
        const checked = hours === view.maxHours;
        return (
          <label
            key={hours ?? "all"}
            className="relative inline-flex h-8 cursor-pointer items-center rounded-full bg-surface-2 px-3 font-[650] text-[13px] text-ink-2 shadow-[inset_0_0_0_1px_var(--pp-line)] transition-colors duration-200 hover:text-foreground has-checked:text-accent-text has-focus-visible:outline-2 has-focus-visible:outline-[var(--pp-accent)] pointer-coarse:h-9"
            data-testid={`time-filter-${hours ?? "all"}`}
          >
            <input
              type="radio"
              name={labelId}
              checked={checked}
              onChange={() => setView({ ...view, maxHours: hours })}
              className="sr-only"
            />
            {checked ? (
              <motion.span
                layoutId="idea-time-thumb"
                transition={thumbTransition}
                className="absolute inset-0 rounded-full bg-accent-soft shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--pp-accent)_45%,transparent)]"
                aria-hidden="true"
              />
            ) : null}
            <span className="relative">
              {hours === null ? t("ideaView.time.all") : t("ideaView.time.upTo", { hours })}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

function SortMenu() {
  const { t } = useTranslation();
  const [view, setView] = useIdeaView();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          className="h-8 rounded-full pointer-coarse:h-9"
          aria-label={t("ideaView.sort.label", { sort: t(`ideaView.sort.${view.sort}`) })}
          data-testid="idea-sort"
          data-sort={view.sort}
        >
          <ArrowDownUp aria-hidden="true" />
          {t(`ideaView.sort.${view.sort}`)}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={view.sort}
          onValueChange={(sort) => {
            const chosen = ideaSorts.find((candidate) => candidate === sort);
            if (chosen === undefined) {
              throw new Error(`Unknown idea sort ${sort}`);
            }
            setView({ ...view, sort: chosen });
          }}
        >
          {ideaSorts.map((sort) => (
            <DropdownMenuRadioItem key={sort} value={sort} data-testid={`idea-sort-${sort}`}>
              {t(`ideaView.sort.${sort}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// The time filter, sort and select button above a page's ideas. While a time is chosen, a line
// says how many of the page's ideas fit. Where the chips take two rows, that line shares the sort's
// row, so the bar stays three rows high at most.
export function IdeaViewBar({
  total,
  fitting,
  select,
}: {
  total: number;
  fitting: number;
  select: ReactNode;
}) {
  const { t } = useTranslation();
  const [{ maxHours }] = useIdeaView();
  return (
    <div className="mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 motion-safe:animate-rise lg:mb-6">
      <TimeChips className="col-span-2 min-[45rem]:col-span-1" />
      <div className="col-start-2 row-start-2 flex items-center gap-2 justify-self-end min-[45rem]:row-start-1">
        <SortMenu />
        {select}
      </div>
      {maxHours === null || fitting === 0 ? null : (
        <p
          className="col-start-1 row-start-2 m-0 text-[13px] text-ink-2 min-[45rem]:col-span-2"
          data-testid="idea-fit-count"
          data-count={fitting}
          data-total={total}
        >
          {t("ideaView.fitCount", { count: fitting, total, hours: maxHours })}
        </p>
      )}
    </div>
  );
}

// In place of the list when no idea fits into the chosen time.
export function NoIdeaFits() {
  const { t } = useTranslation();
  const [view, setView] = useIdeaView();
  return (
    <div
      className="grid justify-items-center gap-2.5 rounded-xl border-[1.5px] border-line-strong border-dashed px-5 py-12 text-center motion-safe:animate-rise"
      data-testid="idea-no-fit"
    >
      <span className="grid size-14 place-items-center rounded-[18px] bg-accent-soft text-accent-text">
        <Clock className="size-[26px] stroke-2" aria-hidden="true" />
      </span>
      <h2 className="m-0 mt-1 font-bold font-display text-xl leading-tight">
        {t("ideaView.noFit.title", { hours: view.maxHours })}
      </h2>
      <p className="m-0 max-w-[36ch] text-ink-2">{t("ideaView.noFit.text")}</p>
      <Button
        variant="secondary"
        className="mt-2"
        onClick={() => setView({ ...view, maxHours: null })}
        data-testid="idea-filter-clear"
      >
        {t("ideaView.noFit.clear")}
      </Button>
    </div>
  );
}
