import type { ProjectRequest } from "@print-planner/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CircleAlert, Link2, PenLine } from "lucide-react";
import { motion } from "motion/react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MakerWorldImport } from "./makerworld-import.tsx";
import { ProjectForm } from "./project-form.tsx";
import {
  type CoverChange,
  changeCover,
  createProject,
  type ImportFallback,
  projectsKey,
  updateProject,
} from "./projects-client.ts";

type Mode = "link" | "manual";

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

interface Fallback {
  url: string;
  reason: ImportFallback;
}

// Shared text often wraps the link in a sentence, so the first URL in it is the link.
function firstUrl(text: string) {
  return /https?:\/\/[^\s<>"']+/i.exec(text)?.[0].replace(/[.,;:!?)\]}]+$/, "") ?? text.trim();
}

// One page for both ways of adding a project; neither is a fallback for the other. It opens on the
// link because MakerWorld is where most models come from.
// With shared text, from the import link, the import starts right away.
export function AddProjectPage({ sharedText }: { sharedText?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("link");
  // Set when an import could not be finished; the manual form then starts with the link.
  const [fallback, setFallback] = useState<Fallback>();
  // Set once the project exists. If its image then fails to save, saving again updates this
  // project instead of creating a second one.
  const created = useRef<string>(undefined);
  const save = useMutation({
    mutationFn: async ({ request, cover }: { request: ProjectRequest; cover: CoverChange }) => {
      const project =
        created.current === undefined
          ? await createProject(request)
          : await updateProject({ id: created.current, project: request });
      created.current = project.id;
      await changeCover(project.id, cover);
      return project;
    },
    onSuccess: async (project) => {
      await queryClient.invalidateQueries({ queryKey: projectsKey });
      await navigate({ to: "/ideas", state: { savedProjectIds: [project.id] } });
    },
  });
  const modeSwitch = (
    <ModeSwitch
      mode={mode}
      onChange={(next) => {
        setFallback(undefined);
        setMode(next);
      }}
    />
  );

  if (mode === "link") {
    return (
      <main className="w-full max-w-[920px] px-4 lg:max-w-[1180px] pt-2 lg:px-10 lg:pt-9">
        <h1 className="m-0 mb-[22px] font-bold font-display text-[34px] leading-[1.05] tracking-[-0.025em] motion-safe:animate-rise lg:text-[42px]">
          {t("projectForm.addTitle")}
        </h1>
        {modeSwitch}
        <MakerWorldImport
          initialUrl={sharedText === undefined ? undefined : firstUrl(sharedText)}
          onFallback={(url, reason) => {
            setFallback({ url, reason });
            setMode("manual");
          }}
        />
      </main>
    );
  }

  return (
    <ProjectForm
      initialLink={fallback?.url}
      heading={t("projectForm.addTitle")}
      intro={
        <>
          {modeSwitch}
          {fallback ? <FallbackNotice reason={fallback.reason} /> : null}
        </>
      }
      submitLabel={t("projectForm.save")}
      onSave={(request, cover) => save.mutate({ request, cover })}
      isSaving={save.isPending}
      saveFailed={save.isError}
    />
  );
}
