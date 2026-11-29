import {
  type ExistingProject,
  type ImportedProfile,
  type ImportPreview,
  importUrlMaxLength,
} from "@print-planner/contracts";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, CircleAlert, Link2 } from "lucide-react";
import {
  type CSSProperties,
  type FormEvent,
  Fragment,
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

function LoadingModel() {
  const { t } = useTranslation();
  return (
    <Card
      className="grid grid-cols-[150px_minmax(0,1fr)] items-center gap-[18px] p-[18px] motion-safe:animate-rise lg:p-[22px]"
      role="status"
      data-testid="import-loading"
    >
      <PrintLoop kind="large" className="w-full" />
      <div>
        <p className="m-0 font-bold font-display text-[18px] leading-tight">
          {t("addProject.link.loading.title")}
        </p>
        <p className="m-0 mt-1 text-[14px] text-ink-2">{t("addProject.link.loading.text")}</p>
      </div>
    </Card>
  );
}

// The names and the separators between them come from one list formatter, so the separators
// follow the language while each name stays its own element.
function OtherPrinters({ printers }: { printers: string[] }) {
  const { t, i18n } = useTranslation();
  const parts = new Intl.ListFormat(i18n.language, { type: "conjunction" }).formatToParts(printers);
  return (
    <span className="text-[13px] text-ink-2 leading-snug">
      {t("addProject.link.otherPrinters")}{" "}
      {parts.map((part, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts come from one profile's list and are never reordered.
        <Fragment key={index}>
          {part.type === "element" ? (
            <span
              className="whitespace-nowrap font-[650] text-foreground"
              data-testid="import-profile-other-printer"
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
        "relative grid w-full cursor-pointer gap-2 rounded-[16px] bg-surface-2 p-4 pr-14 text-left shadow-[inset_0_0_0_1px_var(--pp-line)] transition-[box-shadow,background-color,transform] duration-200 ease-pp hover:bg-surface-3 active:scale-[0.99] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--pp-accent)] has-[:focus-visible]:outline-offset-2",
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
      <span className="flex flex-wrap items-center gap-2">
        <span className="inline-flex h-6 items-center rounded-full bg-surface-3 px-2.5 font-[650] text-[12px] text-foreground">
          {t("addProject.link.printer", { printer: profile.printer })}
        </span>
        {fromLink ? (
          <span
            className="inline-flex h-6 items-center rounded-full bg-accent-soft px-2.5 font-[650] text-[12px] text-accent-text"
            data-testid="import-profile-from-link"
          >
            {t("addProject.link.fromLink")}
          </span>
        ) : null}
      </span>
      <span className="font-[650] text-[15px] leading-snug">{profile.title}</span>
      <ProjectMeta project={profile} timeTestId="import-profile-time" />
      {profile.otherPrinters.length > 0 ? <OtherPrinters printers={profile.otherPrinters} /> : null}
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
      className="mr-auto flex min-w-0 items-start gap-3 text-[14px] leading-snug"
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
          })}
        </span>
      </span>
    </div>
  );
}

type OnFallback = (url: string, reason: ImportFallback) => void;

function ModelPreview({
  preview,
  url,
  onFallback,
}: {
  preview: ImportPreview;
  url: string;
  onFallback: OnFallback;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const headingId = useId();
  const onlyProfile = preview.profiles.length === 1 ? preview.profiles[0]?.id : undefined;
  const preselected = preview.selectedProfileId ?? onlyProfile;
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    new Set(preselected === undefined ? [] : [preselected]),
  );
  const count = selectedIds.size;
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const toQueue = settings.importDestination === "queue";
  const save = useMutation({
    mutationFn: importProject,
    onSuccess: async (result) => {
      if ("fallback" in result) {
        onFallback(url, result.fallback);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: projectsKey });
      await navigate(
        toQueue
          ? { to: "/queue" }
          : {
              to: "/ideas",
              state: { savedProjectIds: result.projects.map((project) => project.id) },
            },
      );
    },
  });

  function toggle(profileId: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (!next.delete(profileId)) {
        next.add(profileId);
      }
      return next;
    });
  }

  function addSelected() {
    const profileIds = preview.profiles
      .map((profile) => profile.id)
      .filter((id) => selectedIds.has(id));
    if (profileIds.length > 0) {
      save.mutate({ url, profileIds });
    }
  }

  return (
    <div className="grid gap-4">
      <Card
        className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-4 p-[18px] motion-safe:animate-rise lg:p-[22px]"
        data-testid="import-model"
      >
        {/* Shown straight from MakerWorld only while choosing; an imported project keeps its own copy. */}
        <img
          src={preview.coverUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="size-[88px] rounded-[18px] bg-surface-2 object-cover"
        />
        <div className="grid min-w-0 gap-1">
          <h2
            className="m-0 font-bold font-display text-[21px] leading-[1.2] tracking-[-0.01em]"
            data-testid="import-model-title"
          >
            {preview.title}
          </h2>
          <span className="text-[13.5px] text-ink-2">
            {t("addProject.link.byAuthor", { author: preview.author })}
          </span>
        </div>
      </Card>

      <Card className="grid gap-4 p-[18px] motion-safe:animate-rise lg:p-[22px]" style={delay(60)}>
        <div className="grid gap-1">
          <h2
            id={headingId}
            className="m-0 font-bold font-display text-[19px] leading-tight lg:text-[21px]"
          >
            {t("addProject.link.profiles")}
          </h2>
          <p className="m-0 text-[13px] text-ink-2">{t("addProject.link.profilesHint")}</p>
        </div>
        {preview.profiles.length > 0 ? (
          <fieldset aria-labelledby={headingId} className="m-0 grid gap-2.5 border-0 p-0">
            {preview.profiles.map((profile) => (
              <ProfileCard
                key={profile.id}
                profile={profile}
                fromLink={profile.id === preview.selectedProfileId}
                selected={selectedIds.has(profile.id)}
                onToggle={() => toggle(profile.id)}
              />
            ))}
          </fieldset>
        ) : (
          <p className="m-0 text-[14px] text-ink-2" data-testid="import-no-profiles">
            {t("addProject.link.noProfiles")}
          </p>
        )}
      </Card>

      <div className="sticky bottom-0 z-20 -mx-4 mt-2 grid gap-2 bg-[var(--pp-glass)] px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] shadow-[inset_0_1px_0_var(--pp-line)] backdrop-blur-[18px] backdrop-saturate-140 lg:mx-0 lg:mb-6 lg:rounded-[22px] lg:px-4 lg:pb-3 lg:shadow-[inset_0_0_0_1px_var(--pp-line-strong),var(--pp-shadow-pop)]">
        {save.isError ? (
          <span
            role="alert"
            className="font-semibold text-[13px] text-destructive"
            data-testid="import-save-error"
          >
            {t("addProject.link.errors.saveFailed")}
          </span>
        ) : null}
        {preview.existing ? (
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-3 rounded-[16px] bg-accent-soft p-3.5 motion-safe:animate-rise">
            <ExistingNotice existing={preview.existing} />
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => navigate({ to: "/ideas" })}
                data-testid="import-cancel"
              >
                {t("addProject.link.existing.cancel")}
              </Button>
              <Button
                type="button"
                variant="tint"
                size="sm"
                disabled={count === 0 || save.isPending}
                onClick={addSelected}
                data-testid="import-confirm"
              >
                {count > 1
                  ? t("addProject.link.existing.addAnywaySeveral", { count })
                  : t("addProject.link.existing.addAnyway")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            <span className="mr-auto text-[13px] text-ink-2">
              {t(toQueue ? "addProject.link.destinationQueue" : "addProject.link.destination", {
                count,
              })}
            </span>
            <Button
              type="button"
              disabled={count === 0 || save.isPending}
              onClick={addSelected}
              data-testid="import-confirm"
            >
              {count > 1
                ? t(
                    toQueue
                      ? "addProject.link.confirmQueueSeveral"
                      : "addProject.link.confirmSeveral",
                    { count },
                  )
                : t(toQueue ? "addProject.link.confirmQueue" : "addProject.link.confirm")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

// Only failures the link is to blame for are explained here; the others lead to the manual form.
const failureMessages = {
  invalid_url: "addProject.link.errors.invalidUrl",
  model_not_found: "addProject.link.errors.modelNotFound",
  profile_not_found: "addProject.link.errors.modelNotFound",
} as const satisfies Record<Exclude<ImportFailure, ImportFallback>, string>;

export function MakerWorldImport({
  initialUrl,
  onFallback,
}: {
  initialUrl: string | undefined;
  onFallback: OnFallback;
}) {
  const { t } = useTranslation();
  const urlId = useId();
  const errorId = useId();
  const urlRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(initialUrl ?? "");
  const load = useMutation({
    mutationFn: previewImport,
    onSuccess: (result, submittedUrl) => {
      if (!("failure" in result)) {
        return;
      }
      if (needsFallback(result.failure)) {
        onFallback(submittedUrl, result.failure);
      } else if (urlRef.current) {
        shake(urlRef.current);
      }
    },
  });

  // Strict mode runs effects twice; one link must load once, not count twice against the limit.
  const startedInitial = useRef(false);
  const startLoad = load.mutate;
  useEffect(() => {
    if (!initialUrl || startedInitial.current) {
      return;
    }
    startedInitial.current = true;
    startLoad(initialUrl);
  }, [initialUrl, startLoad]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (url.trim() === "") {
      urlRef.current?.focus();
      return;
    }
    load.mutate(url);
  }

  const failure = load.data && "failure" in load.data ? load.data.failure : undefined;
  const preview = load.data && "preview" in load.data ? load.data.preview : undefined;
  const message = load.isError
    ? "addProject.link.errors.loadFailed"
    : failure && !needsFallback(failure)
      ? failureMessages[failure]
      : undefined;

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
                aria-invalid={message !== undefined || undefined}
                aria-describedby={message ? errorId : undefined}
                className="pl-10"
                data-testid="import-url-input"
              />
            </span>
            <Button
              type="submit"
              variant={preview ? "secondary" : "default"}
              disabled={load.isPending}
              className="h-[46px]"
              data-testid="import-load"
            >
              {t("addProject.link.load")}
            </Button>
          </div>
          {message ? (
            <span
              id={errorId}
              role="alert"
              className="font-semibold text-[13px] text-destructive"
              data-testid="import-url-error"
              data-failure={failure}
            >
              {t(message)}
            </span>
          ) : null}
        </form>
      </Card>
      {load.isPending ? <LoadingModel /> : null}
      {preview && !load.isPending ? (
        <ModelPreview
          key={`${preview.modelId}:${load.submittedAt}`}
          preview={preview}
          url={load.variables ?? url}
          onFallback={onFallback}
        />
      ) : null}
    </div>
  );
}
