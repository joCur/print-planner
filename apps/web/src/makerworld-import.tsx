import {
  type Collection,
  type ExistingProject,
  type ImportedProfile,
  type ImportPreview,
  importUrlMaxLength,
} from "@print-planner/contracts";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, CircleAlert, Link2, PenLine, RotateCw, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  type ClipboardEvent,
  type CSSProperties,
  type FormEvent,
  Fragment,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./components/ui/button.tsx";
import { Card } from "./components/ui/card.tsx";
import { Input } from "./components/ui/input.tsx";
import { Label } from "./components/ui/label.tsx";
import { cn } from "./lib/utils.ts";
import { PrintLoop } from "./print-loop.tsx";
import { ProjectMeta } from "./project-meta.tsx";
import {
  type ImportFailure,
  type ImportFallback,
  importProject,
  needsFallback,
  previewImport,
  projectsKey,
} from "./projects-client.ts";
import { settingsQuery } from "./settings-client.ts";
import { shake } from "./shake.ts";

function delay(ms: number): CSSProperties {
  return { "--delay": ms } as CSSProperties;
}

// Shared and pasted text often wraps links in sentences, so every web address in it is a link,
// without the punctuation that ends a sentence.
export function linksIn(text: string): string[] {
  return Array.from(text.matchAll(/https?:\/\/[^\s<>"']+/gi), ([match]) =>
    match.replace(/[.,;:!?)\]}]+$/, ""),
  );
}

type LinkFailure = Exclude<ImportFailure, ImportFallback>;

type EntryState =
  | { status: "loading"; request: number }
  | {
      status: "loaded";
      preview: ImportPreview;
      chosen: ReadonlySet<string>;
      saving: boolean;
      saveFailed: boolean;
    }
  // The link is to blame: it is no model link, or no public model is behind it.
  | { status: "refused"; failure: LinkFailure }
  // MakerWorld did not deliver, or the user has to wait; the model can still be added by hand.
  | { status: "unavailable"; reason: ImportFallback }
  | { status: "failed" };

// One link in the list. Attention counts the times its link was pasted again, so the card can
// show itself instead of a second one.
export type ImportEntry = EntryState & { key: number; url: string; attention: number };

export interface UnavailableEntry {
  key: number;
  url: string;
  reason: ImportFallback;
}

// Keys and requests only need to be unique within the page. crypto.randomUUID exists only in
// secure contexts, and a home server is often reached over plain HTTP.
let lastKey = 0;

function nextKey(): number {
  lastKey += 1;
  return lastKey;
}

function loadingEntry(url: string): ImportEntry {
  return { key: nextKey(), url, attention: 0, status: "loading", request: nextKey() };
}

function loadedState(preview: ImportPreview): EntryState {
  const onlyProfile = preview.profiles.length === 1 ? preview.profiles[0]?.id : undefined;
  // A model the user already has is added again only once they choose a profile themselves.
  const preselected = preview.existing ? undefined : (preview.selectedProfileId ?? onlyProfile);
  return {
    status: "loaded",
    preview,
    chosen: new Set(preselected === undefined ? [] : [preselected]),
    saving: false,
    saveFailed: false,
  };
}

function isReady(entry: ImportEntry): entry is ImportEntry & { status: "loaded" } {
  return entry.status === "loaded" && entry.chosen.size > 0 && !entry.saving;
}

interface ListState {
  entries: readonly ImportEntry[];
  // Projects added since the page opened, by import or by hand.
  added: readonly string[];
}

// The links on the add page and what became of them. It lives as long as the page, so switching
// to the manual form and back keeps every link.
export function useImportList({
  initialUrl,
  collection,
  onUnavailable,
}: {
  initialUrl: string | undefined;
  // Where the projects go. Projects added to a collection are ideas there, whatever the import
  // destination says.
  collection: Collection | null;
  // Called when the only link in the list can only be added by hand.
  onUnavailable: (entry: UnavailableEntry) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const toQueue = collection === null && settings.importDestination === "queue";
  const [state, setState] = useState<ListState>(() => ({
    entries: initialUrl ? [loadingEntry(initialUrl)] : [],
    added: [],
  }));
  // Loads and imports finish at any time. They read and change the list here, so each change
  // builds on the one before it, rendered or not.
  const latest = useRef(state);
  const [adding, setAdding] = useState(false);

  function change(next: (current: ListState) => ListState) {
    latest.current = next(latest.current);
    setState(latest.current);
  }

  function changeEntry(key: number, next: (entry: ImportEntry) => ImportEntry) {
    change((current) => ({
      ...current,
      entries: current.entries.map((entry) => (entry.key === key ? next(entry) : entry)),
    }));
  }

  // Without a key, whichever link is left alone counts.
  function fallBackIfAlone(key?: number) {
    const [only, ...others] = latest.current.entries;
    if (
      only?.status === "unavailable" &&
      others.length === 0 &&
      (key === undefined || only.key === key)
    ) {
      onUnavailable({ key: only.key, url: only.url, reason: only.reason });
    }
  }

  // An answer counts only while its entry still waits for it; the entry may have been removed or
  // loaded again meanwhile.
  function settle(key: number, request: number, settled: EntryState) {
    changeEntry(key, (entry) =>
      entry.status === "loading" && entry.request === request
        ? { ...settled, key, url: entry.url, attention: entry.attention }
        : entry,
    );
  }

  async function load(key: number, request: number, url: string) {
    let result: Awaited<ReturnType<typeof previewImport>>;
    try {
      result = await previewImport(url);
    } catch (error) {
      reportError(error);
      settle(key, request, { status: "failed" });
      return;
    }
    if ("preview" in result) {
      settle(key, request, loadedState(result.preview));
    } else if (needsFallback(result.failure)) {
      settle(key, request, { status: "unavailable", reason: result.failure });
      fallBackIfAlone(key);
    } else {
      settle(key, request, { status: "refused", failure: result.failure });
    }
  }

  // Every waiting entry asks for its model once, also when strict mode runs effects twice.
  const requested = useRef(new Set<number>());
  useEffect(() => {
    for (const entry of state.entries) {
      if (entry.status === "loading" && !requested.current.has(entry.request)) {
        requested.current.add(entry.request);
        void load(entry.key, entry.request, entry.url);
      }
    }
  });

  // New links go on top, right below the field they were pasted into. A link already in the list
  // is not listed twice; its card catches the eye instead.
  function add(urls: readonly string[]) {
    const fresh: ImportEntry[] = [];
    const repeated = new Set<number>();
    for (const url of urls) {
      const known = [...fresh, ...latest.current.entries].find((entry) => entry.url === url);
      if (known) {
        repeated.add(known.key);
      } else {
        fresh.push(loadingEntry(url));
      }
    }
    change((current) => ({
      ...current,
      entries: [
        ...fresh,
        ...current.entries.map((entry) =>
          repeated.has(entry.key) ? { ...entry, attention: entry.attention + 1 } : entry,
        ),
      ],
    }));
  }

  function remove(key: number) {
    change((current) => ({
      ...current,
      entries: current.entries.filter((entry) => entry.key !== key),
    }));
  }

  function toggle(key: number, profileId: string) {
    changeEntry(key, (entry) => {
      if (entry.status !== "loaded") {
        return entry;
      }
      const chosen = new Set(entry.chosen);
      if (!chosen.delete(profileId)) {
        chosen.add(profileId);
      }
      return { ...entry, chosen };
    });
  }

  function retry(key: number) {
    changeEntry(key, (entry) => ({
      key: entry.key,
      url: entry.url,
      attention: entry.attention,
      status: "loading",
      request: nextKey(),
    }));
  }

  // Goes where the projects added since the page opened went; among ideas they are highlighted.
  async function showAdded() {
    const savedProjectIds = [...latest.current.added];
    if (collection !== null) {
      await navigate({
        to: "/ideas/collections/$collectionId",
        params: { collectionId: collection.id },
        state: { savedProjectIds },
      });
      return;
    }
    await navigate(toQueue ? { to: "/queue" } : { to: "/ideas", state: { savedProjectIds } });
  }

  // Models are imported one after another in list order, so queued ones keep that order. Whatever
  // is not added stays in the list; once nothing is left, the page shows where the projects went,
  // unless the user stays to add more.
  async function addAll({ stay }: { stay: boolean }) {
    const ready = latest.current.entries.filter(isReady);
    if (ready.length === 0) {
      return;
    }
    setAdding(true);
    const readyKeys = new Set(ready.map((entry) => entry.key));
    change((current) => ({
      ...current,
      entries: current.entries.map((entry) =>
        entry.status === "loaded" && readyKeys.has(entry.key)
          ? { ...entry, saving: true, saveFailed: false }
          : entry,
      ),
    }));
    let addedAny = false;
    for (const entry of ready) {
      const profileIds = entry.preview.profiles
        .map((profile) => profile.id)
        .filter((id) => entry.chosen.has(id));
      try {
        const result = await importProject({
          url: entry.url,
          profileIds,
          collectionId: collection === null ? null : collection.id,
        });
        if ("fallback" in result) {
          changeEntry(entry.key, (current) => ({
            key: current.key,
            url: current.url,
            attention: current.attention,
            status: "unavailable",
            reason: result.fallback,
          }));
        } else {
          addedAny = true;
          change((current) => ({
            entries: current.entries.filter((listed) => listed.key !== entry.key),
            added: [...current.added, ...result.projects.map((project) => project.id)],
          }));
        }
      } catch (error) {
        reportError(error);
        changeEntry(entry.key, (current) =>
          current.status === "loaded" ? { ...current, saving: false, saveFailed: true } : current,
        );
      }
    }
    setAdding(false);
    if (addedAny) {
      await queryClient.invalidateQueries({ queryKey: projectsKey });
    }
    const { entries, added } = latest.current;
    if (!stay && entries.length === 0 && added.length > 0) {
      await showAdded();
      return;
    }
    fallBackIfAlone();
  }

  // A project saved in the manual form counts as added here. The link it came from, if any, is
  // done. Returns whether links are still waiting.
  function addedByHand(projectId: string, key: number | undefined) {
    change((current) => ({
      entries: current.entries.filter((entry) => entry.key !== key),
      added: [...current.added, projectId],
    }));
    return { waiting: latest.current.entries.length > 0, added: latest.current.added };
  }

  return {
    entries: state.entries,
    added: state.added,
    collection,
    toQueue,
    adding,
    add,
    remove,
    toggle,
    retry,
    addAll,
    showAdded,
    addedByHand,
  };
}

export type ImportList = ReturnType<typeof useImportList>;

// The names and the separators between them come from one list formatter, so the separators
// follow the language while each name stays its own element.
function Printers({ printers }: { printers: string[] }) {
  const { t, i18n } = useTranslation();
  const parts = new Intl.ListFormat(i18n.language, { type: "conjunction" }).formatToParts(printers);
  return (
    <span className="text-[13px] text-ink-2 leading-snug">
      {t("addProject.link.printers")}{" "}
      {parts.map((part, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts come from one profile's list and are never reordered.
        <Fragment key={index}>
          {part.type === "element" ? (
            <span
              className="whitespace-nowrap font-[650] text-foreground"
              data-testid="import-profile-printer"
            >
              {part.value}
            </span>
          ) : (
            part.value
          )}
        </Fragment>
      ))}
    </span>
  );
}

function ProfileCard({
  profile,
  fromLink,
  selected,
  onToggle,
}: {
  profile: ImportedProfile;
  fromLink: boolean;
  selected: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  return (
    <label
      className={cn(
        "relative grid w-full cursor-pointer gap-2 rounded-[16px] bg-surface-2 p-4 pr-14 text-left shadow-[inset_0_0_0_1px_var(--pp-line)] transition-[box-shadow,background-color,transform] duration-200 ease-pp hover:bg-surface-3 active:scale-[0.99] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--pp-accent)] has-[:focus-visible]:outline-offset-2 has-[:disabled]:cursor-default",
        selected &&
          "bg-card shadow-[inset_0_0_0_2px_var(--pp-accent),0_0_0_4px_var(--pp-accent-soft)] hover:bg-card",
      )}
      data-testid="import-profile"
      data-profile-id={profile.id}
    >
      <input
        type="checkbox"
        value={profile.id}
        checked={selected}
        onChange={onToggle}
        className="sr-only"
        data-testid="import-profile-checkbox"
      />
      {fromLink ? (
        <span
          className="inline-flex h-6 w-fit items-center rounded-full bg-accent-soft px-2.5 font-[650] text-[12px] text-accent-text"
          data-testid="import-profile-from-link"
        >
          {t("addProject.link.fromLink")}
        </span>
      ) : null}
      <span className="font-[650] text-[15px] leading-snug">{profile.title}</span>
      <ProjectMeta project={profile} timeTestId="import-profile-time" />
      {profile.printers.length > 0 ? <Printers printers={profile.printers} /> : null}
      <span
        className={cn(
          "absolute top-4 right-4 grid size-7 place-items-center rounded-full shadow-[inset_0_0_0_1.5px_var(--pp-line-strong)] transition-colors duration-200",
          selected && "bg-primary text-primary-foreground shadow-none",
        )}
        aria-hidden="true"
      >
        {selected ? <Check className="size-4 stroke-3 motion-safe:animate-pop" /> : null}
      </span>
    </label>
  );
}

const existingMessages = {
  ideas: "addProject.link.existing.inIdeas",
  queue: "addProject.link.existing.inQueue",
  printed: "addProject.link.existing.printed",
} as const satisfies Record<ExistingProject["place"]["view"], string>;

function ExistingNotice({ existing }: { existing: ExistingProject }) {
  const { t } = useTranslation();
  const { place } = existing;
  return (
    <div
      role="alert"
      className="flex min-w-0 items-start gap-3 rounded-[16px] bg-accent-soft p-3.5 text-[14px] leading-snug"
      data-testid="import-existing-notice"
      data-place={place.view}
      data-position={place.view === "queue" ? place.position : undefined}
    >
      <span
        className="grid size-[30px] shrink-0 place-items-center rounded-[10px] bg-primary text-primary-foreground"
        aria-hidden="true"
      >
        <CircleAlert className="size-4 stroke-[2.4]" />
      </span>
      <span className="grid min-w-0 gap-0.5">
        <b className="font-[650]">{t("addProject.link.existing.title")}</b>
        <span className="text-ink-2">
          {t(existingMessages[place.view], {
            title: existing.title,
            position: place.view === "queue" ? place.position : undefined,
          })}{" "}
          {t("addProject.link.existing.chooseToAdd")}
        </span>
      </span>
    </div>
  );
}

function EntryUrl({ url }: { url: string }) {
  return <span className="block truncate text-[13px] text-ink-3">{url}</span>;
}

function LoadingEntry({ url }: { url: string }) {
  const { t } = useTranslation();
  return (
    <div
      className="grid grid-cols-[112px_minmax(0,1fr)] items-center gap-4 pr-10 lg:grid-cols-[150px_minmax(0,1fr)] lg:gap-[18px]"
      role="status"
      data-testid="import-loading"
    >
      <PrintLoop kind="large" className="w-full" />
      <div className="grid min-w-0 gap-1">
        <p className="m-0 font-bold font-display text-[17px] leading-tight lg:text-[18px]">
          {t("addProject.link.loading.title")}
        </p>
        <p className="m-0 text-[13.5px] text-ink-2">{t("addProject.link.loading.text")}</p>
        <EntryUrl url={url} />
      </div>
    </div>
  );
}

function LoadedEntry({
  entry,
  onToggle,
}: {
  entry: ImportEntry & { status: "loaded" };
  onToggle: (profileId: string) => void;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  const { preview } = entry;
  return (
    <>
      <div
        className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-3.5 pr-10 lg:grid-cols-[88px_minmax(0,1fr)] lg:gap-4"
        data-testid="import-model"
      >
        {/* Shown straight from MakerWorld only while choosing; an imported project keeps its own copy. */}
        <img
          src={preview.coverUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="size-16 rounded-[16px] bg-surface-2 object-cover lg:size-[88px] lg:rounded-[18px]"
        />
        <div className="grid min-w-0 gap-1">
          <h2
            className="m-0 font-bold font-display text-[19px] leading-[1.2] tracking-[-0.01em] [overflow-wrap:anywhere] lg:text-[21px]"
            data-testid="import-model-title"
          >
            {preview.title}
          </h2>
          <span className="text-[13.5px] text-ink-2">
            {t("addProject.link.byAuthor", { author: preview.author })}
          </span>
        </div>
      </div>
      {preview.existing ? <ExistingNotice existing={preview.existing} /> : null}
      {preview.profiles.length > 0 ? (
        <fieldset
          aria-labelledby={headingId}
          disabled={entry.saving}
          className="m-0 grid min-w-0 gap-2.5 border-0 p-0"
        >
          <h3 id={headingId} className="m-0 font-[650] text-[14px] text-ink-2">
            {t("addProject.link.profiles")}
          </h3>
          {preview.profiles.map((profile) => (
            <ProfileCard
              key={profile.id}
              profile={profile}
              fromLink={profile.id === preview.selectedProfileId}
              selected={entry.chosen.has(profile.id)}
              onToggle={() => onToggle(profile.id)}
            />
          ))}
        </fieldset>
      ) : (
        <p className="m-0 text-[14px] text-ink-2" data-testid="import-no-profiles">
          {t("addProject.link.noProfiles")}
        </p>
      )}
      {entry.saveFailed ? (
        <span
          role="alert"
          className="font-semibold text-[13px] text-destructive"
          data-testid="import-save-error"
        >
          {t("addProject.link.errors.saveFailed")}
        </span>
      ) : null}
    </>
  );
}

// Only failures the link is to blame for are explained like this; the others offer the manual form.
const failureMessages = {
  invalid_url: "addProject.link.errors.invalidUrl",
  model_not_found: "addProject.link.errors.modelNotFound",
  profile_not_found: "addProject.link.errors.modelNotFound",
} as const satisfies Record<LinkFailure, string>;

const unavailableMessages = {
  import_failed: "addProject.link.unavailable.importFailed",
  rate_limited: "addProject.link.unavailable.rateLimited",
} as const satisfies Record<ImportFallback, string>;

function EntryProblem({
  url,
  tone,
  message,
  testId,
  data,
  children,
}: {
  url: string;
  tone: "danger" | "accent";
  message: string;
  testId: string;
  data: Record<`data-${string}`, string>;
  children?: ReactNode;
}) {
  return (
    <div className="grid gap-3 pr-10">
      <div className="flex items-start gap-3" role="alert" data-testid={testId} {...data}>
        <span
          className={cn(
            "grid size-[30px] shrink-0 place-items-center rounded-[10px]",
            tone === "danger"
              ? "bg-danger-soft text-destructive"
              : "bg-accent-soft text-accent-text",
          )}
          aria-hidden="true"
        >
          <CircleAlert className="size-4 stroke-[2.4]" />
        </span>
        <span className="grid min-w-0 gap-1">
          <span
            className={cn(
              "text-[14px] leading-snug [overflow-wrap:anywhere]",
              tone === "danger" && "font-semibold text-destructive",
            )}
          >
            {message}
          </span>
          <EntryUrl url={url} />
        </span>
      </div>
      {children ? <div className="flex flex-wrap gap-2 pl-[42px]">{children}</div> : null}
    </div>
  );
}

const entryEase = [0.2, 0.8, 0.2, 1] as const;
const entryExit = { opacity: 0, scale: 0.97, transition: { duration: 0.24, ease: entryEase } };
const entryLayout = { layout: { duration: 0.32, ease: entryEase } };

function EntryCard({
  entry,
  list,
  onAddByHand,
}: {
  entry: ImportEntry;
  list: ImportList;
  onAddByHand: OnAddByHand;
}) {
  const { t } = useTranslation();
  const cardRef = useRef<HTMLDivElement>(null);
  const saving = entry.status === "loaded" && entry.saving;

  useEffect(() => {
    const card = cardRef.current;
    if (entry.attention > 0 && card) {
      card.scrollIntoView({ block: "nearest" });
      shake(card);
    }
  }, [entry.attention]);

  const retryButton = (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={() => list.retry(entry.key)}
      data-testid="import-entry-retry"
    >
      <RotateCw aria-hidden="true" />
      {t("addProject.link.retry")}
    </Button>
  );

  return (
    // The list item carries the layout and exit motion; the card inside keeps its CSS entrance.
    <motion.li
      layout
      exit={entryExit}
      transition={entryLayout}
      className="grid min-w-0"
      data-testid="import-entry"
      data-status={entry.status}
      data-url={entry.url}
    >
      <Card
        ref={cardRef}
        className={cn(
          "relative grid min-w-0 gap-4 p-[18px] transition-opacity duration-200 motion-safe:animate-rise lg:p-[22px]",
          saving && "opacity-60",
        )}
        aria-busy={saving || undefined}
      >
        {entry.status === "loading" ? <LoadingEntry url={entry.url} /> : null}
        {entry.status === "loaded" ? (
          <LoadedEntry entry={entry} onToggle={(profileId) => list.toggle(entry.key, profileId)} />
        ) : null}
        {entry.status === "refused" ? (
          <EntryProblem
            url={entry.url}
            tone="danger"
            message={t(failureMessages[entry.failure])}
            testId="import-entry-error"
            data={{ "data-failure": entry.failure }}
          />
        ) : null}
        {entry.status === "unavailable" ? (
          <EntryProblem
            url={entry.url}
            tone="accent"
            message={t(unavailableMessages[entry.reason])}
            testId="import-entry-unavailable"
            data={{ "data-reason": entry.reason }}
          >
            <Button
              type="button"
              variant="tint"
              size="sm"
              onClick={() => onAddByHand({ key: entry.key, url: entry.url, reason: entry.reason })}
              data-testid="import-entry-manual"
            >
              <PenLine aria-hidden="true" />
              {t("addProject.link.addByHand")}
            </Button>
            {retryButton}
          </EntryProblem>
        ) : null}
        {entry.status === "failed" ? (
          <EntryProblem
            url={entry.url}
            tone="danger"
            message={t("addProject.link.errors.loadFailed")}
            testId="import-entry-error"
            data={{ "data-failure": "load_failed" }}
          >
            {retryButton}
          </EntryProblem>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute top-2.5 right-2.5"
          disabled={saving}
          onClick={() => list.remove(entry.key)}
          aria-label={t("addProject.link.remove")}
          data-testid="import-entry-remove"
        >
          <X aria-hidden="true" />
        </Button>
      </Card>
    </motion.li>
  );
}

type OnAddByHand = (entry: UnavailableEntry) => void;

// What the bar says depends on where the projects go.
const destinationTexts = {
  ideas: {
    line: "addProject.link.destination",
    confirm: "addProject.link.confirm",
    confirmSeveral: "addProject.link.confirmSeveral",
    show: "addProject.link.showIdeas",
  },
  queue: {
    line: "addProject.link.destinationQueue",
    confirm: "addProject.link.confirmQueue",
    confirmSeveral: "addProject.link.confirmQueueSeveral",
    show: "addProject.link.showQueue",
  },
  collection: {
    line: "addProject.link.destinationCollection",
    confirm: "addProject.link.confirmCollection",
    confirmSeveral: "addProject.link.confirmCollectionSeveral",
    show: "addProject.link.showCollection",
  },
} as const;

function AddBar({ list, onAddAnother }: { list: ImportList; onAddAnother: () => void }) {
  const { t } = useTranslation();
  const { entries, added, collection, toQueue, adding } = list;
  const texts = destinationTexts[collection !== null ? "collection" : toQueue ? "queue" : "ideas"];
  const count = entries.reduce(
    (sum, entry) => (entry.status === "loaded" ? sum + entry.chosen.size : sum),
    0,
  );
  const ready = entries.some(isReady);
  const choosing = entries.some((entry) => entry.status === "loaded");
  return (
    <div className="sticky bottom-0 z-20 -mx-4 mt-2 grid gap-2 bg-[var(--pp-glass)] px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] shadow-[inset_0_1px_0_var(--pp-line)] backdrop-blur-[18px] backdrop-saturate-140 lg:mx-0 lg:mb-6 lg:rounded-[22px] lg:px-4 lg:pb-3 lg:shadow-[inset_0_0_0_1px_var(--pp-line-strong),var(--pp-shadow-pop)]">
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
        {added.length > 0 ? (
          <span
            role="status"
            className="mr-auto text-[13px] text-foreground"
            data-testid="import-added"
            data-count={added.length}
          >
            {t(entries.length > 0 ? "addProject.link.added" : "addProject.link.addedAll", {
              count: added.length,
            })}
          </span>
        ) : (
          <span
            className="mr-auto min-w-0 text-[13px] text-ink-2 [overflow-wrap:anywhere]"
            data-testid="import-destination"
          >
            {t(texts.line, { count, name: collection?.name })}
          </span>
        )}
        {choosing ? (
          <div className="grid w-full gap-2.5 sm:flex sm:w-auto">
            <Button
              type="button"
              variant="secondary"
              disabled={!ready || adding}
              onClick={onAddAnother}
              data-testid="import-confirm-another"
            >
              {t("addProject.link.confirmAnother")}
            </Button>
            <Button
              type="button"
              disabled={!ready || adding}
              onClick={() => void list.addAll({ stay: false })}
              data-testid="import-confirm"
              data-count={count}
            >
              {count > 1 ? t(texts.confirmSeveral, { count }) : t(texts.confirm)}
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            variant="secondary"
            onClick={() => void list.showAdded()}
            data-testid="import-show-added"
          >
            {t(texts.show)}
          </Button>
        )}
      </div>
    </div>
  );
}

export function MakerWorldImport({
  list,
  onAddByHand,
}: {
  list: ImportList;
  onAddByHand: OnAddByHand;
}) {
  const { t } = useTranslation();
  const urlId = useId();
  const hintId = useId();
  const urlRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState("");

  // A pasted link loads right away and the field stays free for the next one.
  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const links = linksIn(event.clipboardData.getData("text"));
    if (links.length > 0) {
      event.preventDefault();
      list.add(links);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = url.trim();
    if (text === "") {
      urlRef.current?.focus();
      return;
    }
    // Text without a web address is still sent, so the card can say what a model link looks like.
    const links = linksIn(text);
    list.add(links.length > 0 ? links : [text]);
    setUrl("");
  }

  return (
    <div className="grid gap-4">
      <Card className="p-[18px] motion-safe:animate-rise lg:p-[22px]" style={delay(60)}>
        <form className="grid gap-1.5" onSubmit={handleSubmit} data-testid="import-form">
          <Label htmlFor={urlId}>{t("addProject.link.url")}</Label>
          <div className="flex gap-2">
            <span className="relative block min-w-0 flex-1">
              <Link2
                className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-ink-3"
                aria-hidden="true"
              />
              <Input
                ref={urlRef}
                id={urlId}
                name="url"
                type="url"
                inputMode="url"
                autoComplete="off"
                maxLength={importUrlMaxLength}
                value={url}
                placeholder={t("addProject.link.urlPlaceholder")}
                onChange={(event) => setUrl(event.target.value)}
                onPaste={handlePaste}
                autoFocus
                aria-describedby={hintId}
                className="pl-10"
                data-testid="import-url-input"
              />
            </span>
            <Button
              type="submit"
              variant={list.entries.length > 0 ? "secondary" : "default"}
              className="h-[46px]"
              data-testid="import-load"
            >
              {t("addProject.link.load")}
            </Button>
          </div>
          <p id={hintId} className="m-0 text-[13px] text-ink-2">
            {t("addProject.link.urlHint")}
          </p>
        </form>
      </Card>
      <ul
        className="m-0 grid list-none gap-4 p-0 empty:hidden"
        aria-label={t("addProject.link.list")}
        data-testid="import-list"
      >
        <AnimatePresence initial={false}>
          {list.entries.map((entry) => (
            <EntryCard key={entry.key} entry={entry} list={list} onAddByHand={onAddByHand} />
          ))}
        </AnimatePresence>
      </ul>
      {list.entries.some((entry) => entry.status === "loaded") || list.added.length > 0 ? (
        <AddBar
          list={list}
          onAddAnother={() => {
            // The next link can be pasted while the chosen models are still being added.
            urlRef.current?.focus();
            void list.addAll({ stay: true });
          }}
        />
      ) : null}
    </div>
  );
}
