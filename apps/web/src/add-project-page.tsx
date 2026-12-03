import type { ProjectRequest } from "@print-planner/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, CircleAlert, Link2, PenLine } from "lucide-react";
import { motion } from "motion/react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  linksIn,
  MakerWorldImport,
  type UnavailableEntry,
  useImportList,
} from "./makerworld-import.tsx";
import { ProjectForm } from "./project-form.tsx";
import {
  attachThreemf,
  type CoverChange,
  changeCover,
  createProject,
  type ImportFallback,
  projectsKey,
  type ThreemfFailure,
  updateProject,
} from "./projects-client.ts";
import { useNoticeToast } from "./toasts.tsx";

type Mode = "link" | "manual";

// What became of a 3MF chosen for the new project.
type ThreemfOutcome = { refused: { file: File; failure: ThreemfFailure } } | { sliced: boolean };

const modes = [
  { mode: "link", icon: Link2, labelKey: "addProject.modes.link" },
  { mode: "manual", icon: PenLine, labelKey: "addProject.modes.manual" },
] as const;

const thumbTransition = { duration: 0.28, ease: [0.2, 0.8, 0.2, 1] } as const;

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const { t } = useTranslation();
  return (
    <div
      role="tablist"
      aria-label={t("addProject.modes.label")}
      className="mb-[18px] grid w-full auto-cols-fr grid-flow-col rounded-md bg-surface-2 p-[3px] shadow-[inset_0_0_0_1px_var(--pp-line)] motion-safe:animate-rise"
    >
      {modes.map((option) => {
        const active = option.mode === mode;
        return (
          <button
            key={option.mode}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.mode)}
            className="relative inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-[9px] px-3.5 font-semibold text-[14px] text-ink-2 transition-colors duration-200 aria-selected:text-foreground focus-visible:outline-2 focus-visible:outline-[var(--pp-accent)]"
            data-testid={`add-mode-${option.mode}`}
          >
            {active ? (
              <motion.span
                layoutId="add-mode-thumb"
                transition={thumbTransition}
                className="absolute inset-0 rounded-[9px] bg-surface-3 shadow-[0_1px_2px_rgb(0_0_0/0.2)]"
                aria-hidden="true"
              />
            ) : null}
            <option.icon className="relative size-[18px] stroke-2" aria-hidden="true" />
            <span className="relative">{t(option.labelKey)}</span>
          </button>
        );
      })}
    </div>
  );
}

const fallbackMessages = {
  import_failed: "addProject.fallback.importFailed",
  rate_limited: "addProject.fallback.rateLimited",
} as const satisfies Record<ImportFallback, string>;

function FallbackNotice({ reason }: { reason: ImportFallback }) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className="mb-[18px] flex items-start gap-3 rounded-[16px] bg-accent-soft px-4 py-3.5 text-[14px] text-foreground leading-snug shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--pp-accent)_35%,transparent)] motion-safe:animate-rise"
      data-testid="import-fallback-notice"
      data-reason={reason}
    >
      <CircleAlert className="mt-px size-5 shrink-0 text-accent-text" aria-hidden="true" />
      <span>{t(fallbackMessages[reason])}</span>
    </div>
  );
}

// Shown above the empty form once a project was saved to add another, in place of a toast that
// would cover the form's buttons.
function SavedNotice({ title }: { title: string }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="mb-[18px] flex items-center gap-3 rounded-[16px] bg-accent-soft px-4 py-3 text-[14px] text-foreground leading-snug shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--pp-accent)_35%,transparent)] motion-safe:animate-rise"
      data-testid="add-saved-notice"
    >
      <span
        className="grid size-[26px] flex-none place-items-center rounded-full bg-primary text-primary-foreground motion-safe:animate-pop"
        aria-hidden="true"
      >
        <Check className="size-3.5 stroke-3" />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {t("addProject.savedToIdeas", { title })}
      </span>
    </div>
  );
}

// Shared text often wraps the link in a sentence, so the first URL in it is the link.
function firstUrl(text: string) {
  return linksIn(text)[0] ?? text.trim();
}

// One page for both ways of adding a project; neither is a fallback for the other. It opens on the
// link because MakerWorld is where most models come from.
// With shared text, from the import link, the import starts right away.
export function AddProjectPage({ sharedText }: { sharedText?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("link");
  // Read when a link finishes loading, which can be after the user switched to the manual form.
  const modeRef = useRef<Mode>("link");
  // Set when a link could only be added by hand; the manual form then starts with the link.
  const [fallback, setFallback] = useState<UnavailableEntry>();
  // Counts the projects saved by hand to add another, so the manual form starts empty each time.
  const [formRound, setFormRound] = useState(0);
  const [savedTitle, setSavedTitle] = useState<string>();

  function switchMode(next: Mode, nextFallback?: UnavailableEntry) {
    modeRef.current = next;
    setMode(next);
    setFallback(nextFallback);
    setSavedTitle(undefined);
  }

  const imports = useImportList({
    initialUrl: sharedText === undefined ? undefined : firstUrl(sharedText),
    // While the user fills in the manual form, the link's card says it instead.
    onUnavailable: (entry) => {
      if (modeRef.current === "link") {
        switchMode("manual", entry);
      }
    },
  });
  // Set once the project exists. If its image or 3MF then fails to save, saving again updates this
  // project instead of creating a second one.
  const created = useRef<string>(undefined);
  const [threemfRefusal, setThreemfRefusal] = useState<{
    file: File;
    failure: ThreemfFailure;
  }>();
  const showNotice = useNoticeToast();
  const save = useMutation({
    mutationFn: async ({
      request,
      cover,
      threemf,
    }: {
      request: ProjectRequest;
      cover: CoverChange;
      threemf: File | undefined;
      linkKey: number | undefined;
      stay: boolean;
    }) => {
      const project =
        created.current === undefined
          ? await createProject(request)
          : await updateProject({ id: created.current, project: request });
      created.current = project.id;
      await changeCover(project.id, cover);
      if (threemf === undefined) {
        return { project, threemf: undefined };
      }
      const attached = await attachThreemf(project.id, threemf);
      const outcome: ThreemfOutcome =
        "failure" in attached
          ? { refused: { file: threemf, failure: attached.failure } }
          : { sliced: attached.attached.sliced };
      return { project, threemf: outcome };
    },
    onMutate: () => setThreemfRefusal(undefined),
    onSuccess: async ({ project, threemf }, { linkKey, stay }) => {
      if (threemf !== undefined && "refused" in threemf) {
        setThreemfRefusal(threemf.refused);
        return;
      }
      created.current = undefined;
      await queryClient.invalidateQueries({ queryKey: projectsKey });
      if (threemf !== undefined) {
        showNotice(threemf.sliced ? t("threemf.toast.sliced") : t("threemf.toast.unsliced"));
      }
      const { waiting, added } = imports.addedByHand(project.id, linkKey);
      if (waiting) {
        switchMode("link");
        return;
      }
      if (stay) {
        setFallback(undefined);
        setSavedTitle(project.title);
        setFormRound((round) => round + 1);
        return;
      }
      await navigate({ to: "/ideas", state: { savedProjectIds: [...added] } });
    },
  });
  const modeSwitch = <ModeSwitch mode={mode} onChange={(next) => switchMode(next)} />;

  if (mode === "link") {
    return (
      // The form keeps to 1100px, so its fields do not stretch across a wide screen.
      <main className="w-full max-w-[920px] px-4 lg:mx-auto lg:max-w-(--pp-page-width) lg:*:max-w-[1100px] pt-2 lg:px-10 lg:pt-9">
        <h1 className="m-0 mb-[22px] font-bold font-display text-[34px] leading-[1.05] tracking-[-0.025em] motion-safe:animate-rise lg:text-[42px]">
          {t("projectForm.addTitle")}
        </h1>
        {modeSwitch}
        <MakerWorldImport list={imports} onAddByHand={(entry) => switchMode("manual", entry)} />
      </main>
    );
  }

  return (
    <ProjectForm
      key={formRound}
      autoFocusTitle
      initialLink={fallback?.url}
      heading={t("projectForm.addTitle")}
      intro={
        <>
          {modeSwitch}
          {fallback ? <FallbackNotice reason={fallback.reason} /> : null}
          {savedTitle === undefined ? null : <SavedNotice title={savedTitle} />}
        </>
      }
      submitLabel={t("projectForm.save")}
      onSave={(request, cover, threemf) =>
        save.mutate({ request, cover, threemf, linkKey: fallback?.key, stay: false })
      }
      onSaveAndAddAnother={(request, cover, threemf) =>
        save.mutate({ request, cover, threemf, linkKey: fallback?.key, stay: true })
      }
      isSaving={save.isPending}
      saveFailed={save.isError}
      threemfRefusal={threemfRefusal}
    />
  );
}
