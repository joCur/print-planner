import { useSuspenseQuery } from "@tanstack/react-query";
import { FileBox, FileUp } from "lucide-react";
import { type DragEvent, type ReactNode, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./components/ui/button.tsx";
import { formatFileSize } from "./format.ts";
import { cn } from "./lib/utils.ts";
import { type ThreemfFailure, uploadLimitQuery } from "./projects-client.ts";

const failureKeys = {
  too_large: "threemf.errors.tooLarge",
  not_threemf: "threemf.errors.notThreemf",
  slice_data_too_large: "threemf.errors.sliceDataTooLarge",
  unreadable_slice_data: "threemf.errors.unreadableSliceData",
} as const satisfies Record<ThreemfFailure, string>;

// Picks a 3MF by dropping it or choosing it. Only the size can be checked here; whether the file is
// a 3MF the API tells once it has it.
export function ThreemfPicker({
  file,
  emptyText,
  chooseLabel,
  onChoose,
  failure,
  busy = false,
  actions,
}: {
  // The file chosen or attached so far.
  file: { name: string; size: number } | null;
  emptyText: string;
  chooseLabel: string;
  onChoose: (file: File) => void;
  // Why the API refused the file chosen last.
  failure: ThreemfFailure | undefined;
  busy?: boolean;
  actions?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const { data: limit } = useSuspenseQuery(uploadLimitQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [tooLarge, setTooLarge] = useState(false);
  const [dragging, setDragging] = useState(false);
  const shown = tooLarge ? "too_large" : failure;

  function choose(chosen: File) {
    const refused = chosen.size > limit.maxBytes;
    setTooLarge(refused);
    if (!refused) {
      onChoose(chosen);
    }
  }

  function handleDrop(event: DragEvent<HTMLFieldSetElement>) {
    event.preventDefault();
    setDragging(false);
    const dropped = event.dataTransfer.files[0];
    if (dropped !== undefined && !busy) {
      choose(dropped);
    }
  }

  return (
    <div className="grid gap-2">
      <fieldset
        className={cn(
          "m-0 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3.5 rounded-[16px] border-2 border-line-strong border-dashed p-3 transition-colors duration-200 ease-pp",
          dragging && "border-[var(--pp-accent)] bg-accent-soft",
        )}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        aria-label={t("threemf.title")}
        aria-busy={busy || undefined}
        data-testid="threemf-picker"
      >
        <span className="grid size-12 place-items-center rounded-[14px] bg-accent-soft text-accent-text">
          <FileBox className="size-6 stroke-2" aria-hidden="true" />
        </span>
        <div className="grid min-w-0 gap-2.5">
          {file === null ? (
            <p className="m-0 text-[13px] text-ink-2">{emptyText}</p>
          ) : (
            <p className="m-0 grid min-w-0 gap-0.5">
              <span className="truncate font-[650] text-[14px]" data-testid="threemf-file-name">
                {file.name}
              </span>
              <span className="text-[13px] text-ink-3">
                {formatFileSize(i18n.language, file.size)}
              </span>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              aria-describedby={shown ? errorId : undefined}
              data-testid="threemf-choose"
            >
              <FileUp aria-hidden="true" />
              {busy ? t("threemf.uploading") : chooseLabel}
            </Button>
            {actions}
          </div>
        </div>
      </fieldset>
      <input
        ref={inputRef}
        type="file"
        accept=".3mf"
        hidden
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          // Cleared, so choosing the same file again after a refusal is noticed.
          event.target.value = "";
          if (chosen !== undefined) {
            choose(chosen);
          }
        }}
        data-testid="threemf-input"
      />
      {shown ? (
        <span
          id={errorId}
          role="alert"
          className="font-semibold text-[13px] text-destructive"
          data-testid="threemf-error"
          data-reason={shown}
        >
          {t(failureKeys[shown], { size: formatFileSize(i18n.language, limit.maxBytes) })}
        </span>
      ) : null}
    </div>
  );
}
