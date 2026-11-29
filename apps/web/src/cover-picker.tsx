import { coverMediaType, coverMediaTypes, coverSignatureLength } from "@print-planner/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ImagePlus, Trash2 } from "lucide-react";
import { type DragEvent, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./components/ui/button.tsx";
import { formatFileSize } from "./format.ts";
import { cn } from "./lib/utils.ts";
import { PlaceholderCover } from "./project-cover.tsx";
import { uploadLimitQuery } from "./projects-client.ts";

// The image the form shows: none, the one the project has stored, or a file chosen to replace it.
export type CoverValue =
  | { kind: "none" }
  | { kind: "stored"; src: string }
  | { kind: "chosen"; file: File };

type Refusal = "tooLarge" | "unsupportedType";

// The same checks the API makes, so a file it would refuse is never sent.
async function refusalOf(file: File, maxBytes: number): Promise<Refusal | undefined> {
  if (file.size > maxBytes) {
    return "tooLarge";
  }
  const head = new Uint8Array(await file.slice(0, coverSignatureLength).arrayBuffer());
  return coverMediaType(head) === undefined ? "unsupportedType" : undefined;
}

function useObjectUrl(file: File | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (file === undefined) {
      setUrl(undefined);
      return;
    }
    const created = URL.createObjectURL(file);
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [file]);
  return url;
}

// Without an image the preview is the placeholder in the filament colours entered so far, the
// cover the project will have.
export function CoverPicker({
  value,
  onChange,
  filamentColors,
}: {
  value: CoverValue;
  onChange: (value: CoverValue) => void;
  filamentColors: string[];
}) {
  const { t, i18n } = useTranslation();
  const { data: limit } = useSuspenseQuery(uploadLimitQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [refusal, setRefusal] = useState<Refusal>();
  const [dragging, setDragging] = useState(false);
  const chosenUrl = useObjectUrl(value.kind === "chosen" ? value.file : undefined);
  const src = value.kind === "chosen" ? chosenUrl : value.kind === "stored" ? value.src : undefined;

  async function choose(file: File) {
    const refused = await refusalOf(file, limit.maxBytes);
    setRefusal(refused);
    if (refused === undefined) {
      onChange({ kind: "chosen", file });
    }
  }

  function handleDrop(event: DragEvent<HTMLFieldSetElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file !== undefined) {
      void choose(file);
    }
  }

  return (
    <div className="grid gap-2">
      <fieldset
        className={cn(
          "m-0 grid min-w-0 grid-cols-[112px_minmax(0,1fr)] items-center gap-4 rounded-[16px] border-2 border-line-strong border-dashed p-3 transition-colors duration-200 ease-pp sm:grid-cols-[176px_minmax(0,1fr)]",
          dragging && "border-[var(--pp-accent)] bg-accent-soft",
        )}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        aria-label={t("projectForm.cover.title")}
        data-testid="project-cover-picker"
      >
        {src === undefined ? (
          <PlaceholderCover
            filamentColors={filamentColors}
            className="aspect-[4/3] w-full rounded-[12px]"
          />
        ) : (
          <img
            src={src}
            alt={t("projectForm.cover.preview")}
            className="block aspect-[4/3] w-full rounded-[12px] bg-surface-2 object-cover motion-safe:animate-pop"
            data-testid="project-cover-preview"
          />
        )}
        <div className="grid min-w-0 gap-2.5">
          {value.kind === "chosen" ? (
            <p className="m-0 grid min-w-0 gap-0.5">
              <span className="truncate font-[650] text-[14px]">{value.file.name}</span>
              <span className="text-[13px] text-ink-3">
                {formatFileSize(i18n.language, value.file.size)}
              </span>
            </p>
          ) : (
            <p className="m-0 text-[13px] text-ink-2">
              {value.kind === "stored"
                ? t("projectForm.cover.current")
                : t("projectForm.cover.drop", {
                    size: formatFileSize(i18n.language, limit.maxBytes),
                  })}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => inputRef.current?.click()}
              aria-describedby={refusal ? errorId : undefined}
              data-testid="project-cover-choose"
            >
              <ImagePlus aria-hidden="true" />
              {value.kind === "none"
                ? t("projectForm.cover.choose")
                : t("projectForm.cover.replace")}
            </Button>
            {value.kind === "none" ? null : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setRefusal(undefined);
                  onChange({ kind: "none" });
                }}
                data-testid="project-cover-remove"
              >
                <Trash2 aria-hidden="true" />
                {t("projectForm.cover.remove")}
              </Button>
            )}
          </div>
        </div>
      </fieldset>
      <input
        ref={inputRef}
        type="file"
        accept={coverMediaTypes.join(",")}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared, so choosing the same file again after a refusal is noticed.
          event.target.value = "";
          if (file !== undefined) {
            void choose(file);
          }
        }}
        data-testid="project-cover-input"
      />
      {refusal ? (
        <span
          id={errorId}
          role="alert"
          className="font-semibold text-[13px] text-destructive"
          data-testid="project-cover-error"
          data-reason={refusal}
        >
          {t(`projectForm.cover.errors.${refusal}`, {
            size: formatFileSize(i18n.language, limit.maxBytes),
          })}
        </span>
      ) : null}
    </div>
  );
}
