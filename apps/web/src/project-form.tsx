import {
  filamentTypeMaxLength,
  linkMaxLength,
  notesMaxLength,
  type Project,
  type ProjectRequest,
  projectRequestSchema,
  titleMaxLength,
} from "@print-planner/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  type ComponentProps,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
  useId,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./components/ui/button.tsx";
import { Card } from "./components/ui/card.tsx";
import { Input } from "./components/ui/input.tsx";
import { Label } from "./components/ui/label.tsx";
import { CoverPicker, type CoverValue } from "./cover-picker.tsx";
import { formatDuration, formatFileSize, formatGrams } from "./format.ts";
import { cn } from "./lib/utils.ts";
import { coverSrc } from "./project-cover.tsx";
import { type CoverChange, type ThreemfFailure, uploadLimitQuery } from "./projects-client.ts";
import { shake } from "./shake.ts";
import { ThreemfPicker } from "./threemf-picker.tsx";

type SaveHandler = (request: ProjectRequest, cover: CoverChange, threemf: File | undefined) => void;

interface PlateRow {
  key: number;
  hours: string;
  minutes: string;
  grams: string;
}

interface FilamentRow {
  key: number;
  color: string;
  type: string;
  grams: string;
}

// Common filament types offered as suggestions; any other type can be typed in.
const filamentTypeSuggestions = ["PLA", "PLA Silk", "PLA-CF", "PETG", "ABS", "ASA", "TPU", "PC"];

const rowEase = [0.2, 0.8, 0.2, 1] as const;
const rowEnter = { opacity: 0, y: -8 };
const rowShown = { opacity: 1, y: 0, transition: { duration: 0.26, ease: rowEase } };
const rowExit = {
  opacity: 0,
  scale: 0.96,
  transition: { duration: 0.18, ease: rowEase },
};

// Rows only need keys that are unique within the page. crypto.randomUUID exists only in secure
// contexts, and a home server is often reached over plain HTTP.
let lastRowKey = 0;

function nextRowKey(): number {
  lastRowKey += 1;
  return lastRowKey;
}

function emptyPlate(): PlateRow {
  return { key: nextRowKey(), hours: "", minutes: "", grams: "" };
}

function emptyFilament(): FilamentRow {
  return { key: nextRowKey(), color: "#ffd60a", type: "", grams: "" };
}

// Zero fields stay empty, the same way they are left when a project is first entered.
function toField(value: number): string {
  return value === 0 ? "" : String(value);
}

function plateRows(project: Project | undefined): PlateRow[] {
  return (project?.plates ?? []).map((plate) => ({
    key: nextRowKey(),
    hours: toField(Math.floor(plate.estimatedMinutes / 60)),
    minutes: toField(plate.estimatedMinutes % 60),
    grams: toField(plate.filamentGrams),
  }));
}

function filamentRows(project: Project | undefined): FilamentRow[] {
  return (project?.filaments ?? []).map((filament) => ({
    key: nextRowKey(),
    color: filament.color,
    type: filament.type,
    grams: toField(filament.grams),
  }));
}

// An empty number field counts as zero: a plate under an hour leaves the hours empty.
function toNumber(value: string): number {
  return value.trim() === "" ? 0 : Number(value);
}

function plateMinutes(plate: PlateRow): number {
  return toNumber(plate.hours) * 60 + toNumber(plate.minutes);
}

function toRequest(
  title: string,
  notes: string,
  link: string,
  dueDate: string,
  plates: PlateRow[],
  filaments: FilamentRow[],
): ProjectRequest {
  return {
    title,
    notes: notes.trim() === "" ? null : notes,
    link: link.trim() === "" ? null : link.trim(),
    dueDate: dueDate === "" ? null : dueDate,
    plates: plates.map((plate) => ({
      estimatedMinutes: plateMinutes(plate),
      filamentGrams: toNumber(plate.grams),
    })),
    filaments: filaments.map((filament) => ({
      type: filament.type,
      color: filament.color,
      grams: toNumber(filament.grams),
    })),
  };
}

function coverValue(project: Project | undefined): CoverValue {
  return project?.coverId
    ? { kind: "stored", src: coverSrc(project.id, project.coverId) }
    : { kind: "none" };
}

function coverChange(cover: CoverValue, project: Project | undefined): CoverChange {
  if (cover.kind === "chosen") {
    return { kind: "replace", file: cover.file };
  }
  if (cover.kind === "none" && project?.coverId) {
    return { kind: "remove" };
  }
  return { kind: "keep" };
}

function delay(ms: number): CSSProperties {
  return { "--delay": ms } as CSSProperties;
}

function UnitInput({ unit, className, ...props }: ComponentProps<typeof Input> & { unit: string }) {
  return (
    <span className={cn("relative block", className)}>
      <Input type="number" min={0} className="pr-9 pl-3 sm:pr-11 sm:pl-3.5" {...props} />
      <span
        className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 sm:right-3.5 font-[650] text-[13px] text-ink-3"
        aria-hidden="true"
      >
        {unit}
      </span>
    </span>
  );
}

function SectionCard({
  title,
  hint,
  children,
  delayMs,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  delayMs: number;
}) {
  return (
    <Card
      className="grid gap-4 p-[18px] motion-safe:animate-rise lg:p-[22px]"
      style={delay(delayMs)}
    >
      <div className="grid gap-1">
        <h2 className="m-0 font-bold font-display text-[19px] leading-tight lg:text-[21px]">
          {title}
        </h2>
        {hint ? <p className="m-0 text-[13px] text-ink-2">{hint}</p> : null}
      </div>
      {children}
    </Card>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="self-end"
    >
      <X aria-hidden="true" />
    </Button>
  );
}

function AddRowButton({
  label,
  onClick,
  testId,
}: {
  label: string;
  onClick: () => void;
  testId: string;
}) {
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={onClick}
      className="justify-self-start"
      data-testid={testId}
    >
      <Plus aria-hidden="true" />
      {label}
    </Button>
  );
}

// The form for adding a project and for editing one; without a project it starts empty.
export function ProjectForm({
  project,
  initialLink,
  heading,
  intro,
  submitLabel,
  onSave,
  isSaving,
  saveFailed,
  threemfRefusal,
  returnToProject,
  onSaveAndAddAnother,
  autoFocusTitle = false,
}: {
  project?: Project;
  // A link for a new project to start with, such as the link of an import that failed.
  initialLink?: string | undefined;
  heading: string;
  // Shown between the heading and the form, such as the add page's mode switch.
  intro?: ReactNode;
  submitLabel: string;
  // The image is saved apart from the fields, as a change to what the project had, and so is a 3MF
  // chosen for a new project.
  onSave: SaveHandler;
  isSaving: boolean;
  saveFailed: boolean;
  // A 3MF the API refused for a new project, and why.
  threemfRefusal?: { file: File; failure: ThreemfFailure } | undefined;
  // The id of the project whose page cancelling returns to; without one, cancelling goes to Ideas.
  returnToProject?: string | undefined;
  // Offered while adding, for entering several projects in a row.
  onSaveAndAddAnother?: SaveHandler;
  autoFocusTitle?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { data: uploadLimit } = useSuspenseQuery(uploadLimitQuery);
  const titleId = useId();
  const titleErrorId = useId();
  const notesId = useId();
  const linkId = useId();
  const linkErrorId = useId();
  const dueDateId = useId();
  const filamentTypesId = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const linkRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState(project?.title ?? "");
  const [notes, setNotes] = useState(project?.notes ?? "");
  const [link, setLink] = useState(project?.link ?? initialLink ?? "");
  // The date field's own format, YYYY-MM-DD, or empty for no due date.
  const [dueDate, setDueDate] = useState(project?.dueDate ?? "");
  const [titleMissing, setTitleMissing] = useState(false);
  const [linkInvalid, setLinkInvalid] = useState(false);
  // An imported project keeps the MakerWorld page it came from as its link and MakerWorld's image
  // as its cover; the API keeps both.
  const manual = project?.source !== "makerworld";
  const [plates, setPlates] = useState(() => plateRows(project));
  const [filaments, setFilaments] = useState(() => filamentRows(project));
  const [cover, setCover] = useState(() => coverValue(project));
  // A project being edited gets its 3MF on its own page.
  const [threemf, setThreemf] = useState<File>();

  function updatePlate(key: number, change: Partial<PlateRow>) {
    setPlates((rows) => rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  }

  function updateFilament(key: number, change: Partial<FilamentRow>) {
    setFilaments((rows) => rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  }

  function submit(save: SaveHandler) {
    if (title.trim() === "") {
      setTitleMissing(true);
      const field = titleRef.current;
      if (field) {
        field.focus();
        shake(field);
      }
      return;
    }
    if (manual && !projectRequestSchema.shape.link.safeParse(link).success) {
      setLinkInvalid(true);
      const field = linkRef.current;
      if (field) {
        field.focus();
        shake(field);
      }
      return;
    }
    save(
      toRequest(title, notes, link, dueDate, plates, filaments),
      coverChange(cover, project),
      threemf,
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit(onSave);
  }

  const addingAnother = onSaveAndAddAnother !== undefined;
  const totalMinutes = plates.reduce((sum, plate) => sum + plateMinutes(plate), 0);
  const totalGrams = plates.reduce((sum, plate) => sum + toNumber(plate.grams), 0);

  return (
    // The form keeps to 1100px, so its fields do not stretch across a wide screen.
    <main className="w-full max-w-[920px] px-4 lg:mx-auto lg:max-w-(--pp-page-width) lg:*:max-w-[1100px] pt-2 lg:px-10 lg:pt-9">
      <h1 className="m-0 mb-[22px] font-bold font-display text-[34px] leading-[1.05] tracking-[-0.025em] motion-safe:animate-rise lg:text-[42px]">
        {heading}
      </h1>
      {intro}

      <form className="grid gap-4" onSubmit={handleSubmit} data-testid="project-form">
        <SectionCard title={t("projectForm.basics.title")} delayMs={60}>
          <div className="grid gap-1.5">
            <Label htmlFor={titleId}>{t("projectForm.basics.projectTitle")}</Label>
            <Input
              ref={titleRef}
              id={titleId}
              name="title"
              value={title}
              maxLength={titleMaxLength}
              autoComplete="off"
              autoFocus={autoFocusTitle}
              placeholder={t("projectForm.basics.titlePlaceholder")}
              onChange={(event) => {
                setTitle(event.target.value);
                setTitleMissing(false);
              }}
              aria-invalid={titleMissing || undefined}
              aria-describedby={titleMissing ? titleErrorId : undefined}
              data-testid="project-title-input"
            />
            {titleMissing ? (
              <span
                id={titleErrorId}
                role="alert"
                className="font-semibold text-[13px] text-destructive"
                data-testid="project-title-error"
              >
                {t("projectForm.errors.titleMissing")}
              </span>
            ) : null}
          </div>
          {manual ? (
            <div className="grid gap-1.5">
              <Label htmlFor={linkId}>
                {t("projectForm.basics.link")}{" "}
                <span className="font-normal text-ink-3">{t("projectForm.optional")}</span>
              </Label>
              <Input
                ref={linkRef}
                id={linkId}
                name="link"
                // The form shows its own message for a wrong link instead of the browser's.
                type="text"
                inputMode="url"
                autoComplete="url"
                value={link}
                maxLength={linkMaxLength}
                placeholder={t("projectForm.basics.linkPlaceholder")}
                onChange={(event) => {
                  setLink(event.target.value);
                  setLinkInvalid(false);
                }}
                aria-invalid={linkInvalid || undefined}
                aria-describedby={linkInvalid ? linkErrorId : undefined}
                data-testid="project-link-input"
              />
              {linkInvalid ? (
                <span
                  id={linkErrorId}
                  role="alert"
                  className="font-semibold text-[13px] text-destructive"
                  data-testid="project-link-error"
                >
                  {t("projectForm.errors.linkInvalid")}
                </span>
              ) : null}
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor={dueDateId}>
              {t("projectForm.basics.dueDate")}{" "}
              <span className="font-normal text-ink-3">{t("projectForm.optional")}</span>
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id={dueDateId}
                name="dueDate"
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className="sm:max-w-[240px]"
                data-testid="project-due-date-input"
              />
              {dueDate === "" ? null : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setDueDate("")}
                  aria-label={t("projectForm.basics.clearDueDate")}
                  title={t("projectForm.basics.clearDueDate")}
                  data-testid="project-due-date-clear"
                >
                  <X aria-hidden="true" />
                </Button>
              )}
            </div>
            <span className="text-[13px] text-ink-3">{t("projectForm.basics.dueDateHint")}</span>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={notesId}>
              {t("projectForm.basics.notes")}{" "}
              <span className="font-normal text-ink-3">{t("projectForm.optional")}</span>
            </Label>
            <textarea
              id={notesId}
              name="notes"
              value={notes}
              maxLength={notesMaxLength}
              rows={3}
              onChange={(event) => setNotes(event.target.value)}
              className="min-h-[92px] w-full resize-y rounded-md border border-input bg-surface-2 px-3.5 py-3 text-base text-foreground transition-[border-color,box-shadow,background-color] duration-200 ease-pp placeholder:text-ink-3 focus:border-[color-mix(in_srgb,var(--pp-accent)_75%,transparent)] focus:bg-card focus:shadow-[0_0_0_4px_var(--pp-accent-soft)] focus:outline-none"
              data-testid="project-notes-input"
            />
          </div>
        </SectionCard>

        {manual ? (
          <SectionCard
            title={t("projectForm.cover.title")}
            hint={t("projectForm.cover.hint")}
            delayMs={120}
          >
            <CoverPicker
              value={cover}
              onChange={setCover}
              filamentColors={filaments.map((filament) => filament.color)}
            />
          </SectionCard>
        ) : null}

        {project === undefined ? (
          <SectionCard title={t("threemf.title")} hint={t("threemf.formHint")} delayMs={150}>
            <ThreemfPicker
              file={threemf ?? null}
              emptyText={t("threemf.drop", {
                size: formatFileSize(i18n.language, uploadLimit.maxBytes),
              })}
              chooseLabel={threemf === undefined ? t("threemf.choose") : t("threemf.replace")}
              onChoose={setThreemf}
              failure={threemfRefusal?.file === threemf ? threemfRefusal?.failure : undefined}
              actions={
                threemf === undefined ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setThreemf(undefined)}
                    data-testid="threemf-remove"
                  >
                    <Trash2 aria-hidden="true" />
                    {t("threemf.remove")}
                  </Button>
                )
              }
            />
          </SectionCard>
        ) : null}

        <SectionCard
          title={t("projectForm.plates.title")}
          hint={t("projectForm.plates.hint")}
          delayMs={180}
        >
          {plates.length > 0 ? (
            <ol className="m-0 grid list-none gap-3 p-0">
              <AnimatePresence initial={false}>
                {plates.map((plate, index) => {
                  const number = index + 1;
                  return (
                    <motion.li
                      key={plate.key}
                      layout
                      initial={rowEnter}
                      animate={rowShown}
                      exit={rowExit}
                      className="grid grid-cols-[18px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.15fr)_auto] items-end gap-1.5 sm:grid-cols-[30px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.15fr)_auto] sm:gap-2"
                      data-testid="plate-row"
                    >
                      <span
                        className="grid h-[46px] place-items-center font-bold font-display text-[17px] text-ink-3"
                        aria-hidden="true"
                      >
                        {number}
                      </span>
                      <UnitInput
                        unit={t("units.hours")}
                        step={1}
                        inputMode="numeric"
                        value={plate.hours}
                        onChange={(event) => updatePlate(plate.key, { hours: event.target.value })}
                        aria-label={t("projectForm.plates.hours", { number })}
                        data-testid="plate-hours-input"
                      />
                      <UnitInput
                        unit={t("units.minutes")}
                        step={1}
                        max={59}
                        inputMode="numeric"
                        value={plate.minutes}
                        onChange={(event) =>
                          updatePlate(plate.key, { minutes: event.target.value })
                        }
                        aria-label={t("projectForm.plates.minutes", { number })}
                        data-testid="plate-minutes-input"
                      />
                      <UnitInput
                        unit={t("units.grams")}
                        step="any"
                        inputMode="decimal"
                        value={plate.grams}
                        onChange={(event) => updatePlate(plate.key, { grams: event.target.value })}
                        aria-label={t("projectForm.plates.grams", { number })}
                        data-testid="plate-grams-input"
                      />
                      <RemoveButton
                        label={t("projectForm.plates.remove", { number })}
                        onClick={() =>
                          setPlates((rows) => rows.filter((row) => row.key !== plate.key))
                        }
                      />
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ol>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <AddRowButton
              label={t("projectForm.plates.add")}
              onClick={() => setPlates((rows) => [...rows, emptyPlate()])}
              testId="add-plate"
            />
            {plates.length > 0 ? (
              <output
                className="flex items-baseline gap-3 rounded-[14px] bg-accent-soft px-4 py-2.5 text-accent-text"
                data-testid="plates-total"
              >
                <span className="font-[650] text-[13px]">{t("projectForm.plates.total")}</span>
                <span className="font-bold font-display text-[20px] leading-none">
                  {formatDuration(t, totalMinutes)}
                </span>
                <span className="font-[650] text-[13px]">
                  {formatGrams(t, i18n.language, totalGrams)}
                </span>
              </output>
            ) : null}
          </div>
        </SectionCard>

        <SectionCard
          title={t("projectForm.filaments.title")}
          hint={t("projectForm.filaments.hint")}
          delayMs={240}
        >
          <datalist id={filamentTypesId}>
            {filamentTypeSuggestions.map((type) => (
              <option key={type} value={type} />
            ))}
          </datalist>
          {filaments.length > 0 ? (
            <ol className="m-0 grid list-none gap-3 p-0">
              <AnimatePresence initial={false}>
                {filaments.map((filament, index) => {
                  const number = index + 1;
                  return (
                    <motion.li
                      key={filament.key}
                      layout
                      initial={rowEnter}
                      animate={rowShown}
                      exit={rowExit}
                      className="grid grid-cols-[46px_minmax(0,1.6fr)_minmax(0,1fr)_auto] items-end gap-1.5 sm:gap-2"
                      data-testid="filament-row"
                    >
                      <label
                        className="relative block size-[46px] cursor-pointer overflow-hidden rounded-md shadow-[inset_0_0_0_1px_var(--pp-line-strong)] transition-transform duration-[140ms] ease-pp focus-within:outline-2 focus-within:outline-[var(--pp-accent)] focus-within:outline-offset-2 active:scale-94"
                        style={{ background: filament.color }}
                      >
                        <input
                          type="color"
                          value={filament.color}
                          onChange={(event) =>
                            updateFilament(filament.key, { color: event.target.value })
                          }
                          aria-label={t("projectForm.filaments.color", { number })}
                          className="absolute inset-0 size-full cursor-pointer opacity-0"
                          data-testid="filament-color-input"
                        />
                      </label>
                      <Input
                        list={filamentTypesId}
                        required
                        maxLength={filamentTypeMaxLength}
                        value={filament.type}
                        placeholder={t("projectForm.filaments.typePlaceholder")}
                        onChange={(event) =>
                          updateFilament(filament.key, { type: event.target.value })
                        }
                        aria-label={t("projectForm.filaments.type", { number })}
                        data-testid="filament-type-input"
                      />
                      <UnitInput
                        unit={t("units.grams")}
                        step="any"
                        inputMode="decimal"
                        value={filament.grams}
                        onChange={(event) =>
                          updateFilament(filament.key, { grams: event.target.value })
                        }
                        aria-label={t("projectForm.filaments.grams", { number })}
                        data-testid="filament-grams-input"
                      />
                      <RemoveButton
                        label={t("projectForm.filaments.remove", { number })}
                        onClick={() =>
                          setFilaments((rows) => rows.filter((row) => row.key !== filament.key))
                        }
                      />
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ol>
          ) : null}
          <AddRowButton
            label={t("projectForm.filaments.add")}
            onClick={() => setFilaments((rows) => [...rows, emptyFilament()])}
            testId="add-filament"
          />
        </SectionCard>

        <div className="sticky bottom-0 z-20 -mx-4 mt-2 grid gap-2 bg-[var(--pp-glass)] px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] shadow-[inset_0_1px_0_var(--pp-line)] backdrop-blur-[18px] backdrop-saturate-140 lg:mx-0 lg:mb-6 lg:rounded-[22px] lg:px-4 lg:pb-3 lg:shadow-[inset_0_0_0_1px_var(--pp-line-strong),var(--pp-shadow-pop)]">
          {saveFailed ? (
            <span
              role="alert"
              className="font-semibold text-[13px] text-destructive"
              data-testid="project-save-error"
            >
              {t("projectForm.errors.saveFailed")}
            </span>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2.5">
            <Button variant="secondary" asChild className={cn(addingAnother && "max-sm:grow")}>
              {returnToProject === undefined ? (
                <Link to="/ideas">{t("projectForm.cancel")}</Link>
              ) : (
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: returnToProject }}
                  data-testid="project-form-cancel"
                >
                  {t("projectForm.cancel")}
                </Link>
              )}
            </Button>
            {addingAnother ? (
              <Button
                type="button"
                variant="secondary"
                disabled={isSaving}
                onClick={(event) => {
                  // Enter keeps submitting with the main button, so this one asks for the
                  // browser's checks itself.
                  if (event.currentTarget.form?.reportValidity()) {
                    submit(onSaveAndAddAnother);
                  }
                }}
                className="max-sm:grow"
                data-testid="project-save-another"
              >
                {t("projectForm.saveAndAddAnother")}
              </Button>
            ) : null}
            <Button
              type="submit"
              disabled={isSaving}
              className={cn(addingAnother && "max-sm:basis-full")}
              data-testid="project-save"
            >
              {submitLabel}
            </Button>
          </div>
        </div>
      </form>
    </main>
  );
}
