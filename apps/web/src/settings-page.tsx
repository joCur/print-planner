import type { Settings } from "@print-planner/contracts";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { Check, Inbox, Languages, LogOut, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { type CSSProperties, type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./components/ui/button.tsx";
import { Card } from "./components/ui/card.tsx";
import { applyLanguage } from "./i18n.ts";
import { saveSettings, settingsQuery } from "./settings-client.ts";
import { SignOutFailed, useSignOut } from "./sign-out.tsx";

const appRoute = getRouteApi("/app");

const thumbTransition = { duration: 0.28, ease: [0.2, 0.8, 0.2, 1] } as const;

function delay(ms: number): CSSProperties {
  return { "--delay": ms } as CSSProperties;
}

type Field = keyof Settings;

interface Choice<T extends string> {
  value: T;
  labelKey: string;
}

const languageChoices: Choice<"de" | "en">[] = [
  { value: "de", labelKey: "settings.language.de" },
  { value: "en", labelKey: "settings.language.en" },
];

const destinationChoices: Choice<Settings["importDestination"]>[] = [
  { value: "ideas", labelKey: "settings.importDestination.ideas" },
  { value: "queue", labelKey: "settings.importDestination.queue" },
];

// A radio group drawn as a segmented control; the thumb slides to the chosen option.
function SegmentedChoice<T extends string>({
  name,
  labelledBy,
  choices,
  value,
  onChange,
}: {
  name: Field;
  labelledBy: string;
  choices: Choice<T>[];
  value: T | undefined;
  onChange: (value: T) => void;
}) {
  const { t } = useTranslation();
  return (
    <fieldset
      aria-labelledby={labelledBy}
      className="m-0 grid w-full auto-cols-fr grid-flow-col rounded-md border-0 bg-surface-2 p-[3px] shadow-[inset_0_0_0_1px_var(--pp-line)]"
    >
      {choices.map((choice) => {
        const checked = choice.value === value;
        return (
          <label
            key={choice.value}
            className="relative inline-flex h-11 cursor-pointer items-center justify-center rounded-[9px] px-3.5 font-semibold text-[14px] text-ink-2 transition-colors duration-200 has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-[var(--pp-accent)]"
            data-testid={`settings-${name}-${choice.value}`}
          >
            <input
              type="radio"
              name={name}
              value={choice.value}
              checked={checked}
              onChange={() => onChange(choice.value)}
              className="sr-only"
            />
            {checked ? (
              <motion.span
                layoutId={`settings-${name}-thumb`}
                transition={thumbTransition}
                className="absolute inset-0 rounded-[9px] bg-surface-3 shadow-[0_1px_2px_rgb(0_0_0/0.2)]"
                aria-hidden="true"
              />
            ) : null}
            <span className="relative">{t(choice.labelKey)}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

function SettingCard({
  icon: Icon,
  titleId,
  titleKey,
  hintKey,
  saved,
  index,
  children,
}: {
  icon: LucideIcon;
  titleId: string;
  titleKey: string;
  hintKey: string;
  saved: boolean;
  index: number;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Card
      className="grid gap-4 p-[18px] motion-safe:animate-rise lg:p-[22px]"
      style={delay(60 + index * 45)}
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 flex-none place-items-center rounded-[12px] bg-accent-soft text-accent-text">
          <Icon className="size-5 stroke-2" aria-hidden="true" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2
            id={titleId}
            className="m-0 font-bold font-display text-[19px] leading-tight lg:text-[21px]"
          >
            {t(titleKey)}
          </h2>
          <p className="m-0 text-[13px] text-ink-2">{t(hintKey)}</p>
        </div>
        {saved ? (
          <span
            role="status"
            className="inline-flex items-center gap-1 font-semibold text-[12.5px] text-ink-2 motion-safe:animate-pop"
          >
            <Check className="size-4 stroke-[2.4] text-accent-text" aria-hidden="true" />
            {t("settings.saved")}
          </span>
        ) : null}
      </div>
      {children}
    </Card>
  );
}

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const { session } = appRoute.useRouteContext();
  const queryClient = useQueryClient();
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const signOut = useSignOut();
  const languageId = useId();
  const destinationId = useId();
  // The card whose change was saved last, so its confirmation is shown there.
  const [savedField, setSavedField] = useState<Field>();

  const save = useMutation({
    // Changes are sent one after another, so the last one chosen is the one stored.
    scope: { id: "settings" },
    mutationFn: ({ next }: { next: Settings; field: Field }) => saveSettings(next),
    onMutate: async ({ next }) => {
      setSavedField(undefined);
      const previous = queryClient.getQueryData(settingsQuery.queryKey);
      queryClient.setQueryData(settingsQuery.queryKey, next);
      await applyLanguage(next.language);
      return { previous };
    },
    onSuccess: (_saved, { field }) => setSavedField(field),
    onError: async (_error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(settingsQuery.queryKey, context.previous);
        await applyLanguage(context.previous.language);
      }
    },
  });

  function change(field: Field, next: Settings) {
    save.mutate({ next, field });
  }

  // Until a language is chosen the app follows the browser, and the control shows that one.
  const shownLanguage =
    settings.language ?? languageChoices.find((c) => c.value === i18n.language)?.value;

  return (
    <main className="w-full max-w-[920px] px-4 lg:mx-auto lg:max-w-(--pp-page-width) pt-2 pb-[150px] lg:px-10 lg:pt-9 lg:pb-16">
      <h1 className="m-0 mb-[22px] font-bold font-display text-[34px] leading-[1.05] tracking-[-0.025em] motion-safe:animate-rise lg:text-[42px]">
        {t("settings.title")}
      </h1>
      <div className="grid max-w-[560px] gap-4">
        <SettingCard
          icon={Languages}
          titleId={languageId}
          titleKey="settings.language.title"
          hintKey="settings.language.hint"
          saved={savedField === "language"}
          index={0}
        >
          <SegmentedChoice
            name="language"
            labelledBy={languageId}
            choices={languageChoices}
            value={shownLanguage}
            onChange={(language) => change("language", { ...settings, language })}
          />
        </SettingCard>
        <SettingCard
          icon={Inbox}
          titleId={destinationId}
          titleKey="settings.importDestination.title"
          hintKey="settings.importDestination.hint"
          saved={savedField === "importDestination"}
          index={1}
        >
          <SegmentedChoice
            name="importDestination"
            labelledBy={destinationId}
            choices={destinationChoices}
            value={settings.importDestination}
            onChange={(importDestination) =>
              change("importDestination", { ...settings, importDestination })
            }
          />
        </SettingCard>
        {save.isError ? (
          <span
            role="alert"
            className="font-semibold text-[13px] text-destructive"
            data-testid="settings-save-error"
          >
            {t("settings.saveFailed")}
          </span>
        ) : null}
        <Card
          className="flex flex-wrap items-center gap-3 p-[18px] motion-safe:animate-rise lg:p-[22px]"
          style={delay(150)}
        >
          <div className="grid min-w-0 flex-1 gap-0.5">
            <h2 className="m-0 font-bold font-display text-[19px] leading-tight lg:text-[21px]">
              {t("settings.account.title")}
            </h2>
            <span className="truncate text-[13px] text-ink-2">{session.user.email}</span>
          </div>
          <Button
            variant="secondary"
            disabled={signOut.isPending}
            onClick={() => signOut.mutate()}
            data-testid="settings-sign-out"
          >
            <LogOut aria-hidden="true" />
            {t("account.signOut")}
          </Button>
          {signOut.isError ? <SignOutFailed /> : null}
        </Card>
      </div>
    </main>
  );
}
