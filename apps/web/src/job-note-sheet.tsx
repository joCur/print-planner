import { type Job, jobNoteMaxLength } from "@print-planner/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./components/ui/button.tsx";
import { Input } from "./components/ui/input.tsx";
import { Label } from "./components/ui/label.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./components/ui/sheet.tsx";
import { changeJobNote, projectsKey } from "./projects-client.ts";
import { useUndoToast } from "./toasts.tsx";

function NoteForm({ job, onDone }: { job: Job; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const showUndo = useUndoToast();
  const fieldId = useId();
  const [note, setNote] = useState(job.note ?? "");
  const save = useMutation({
    mutationFn: changeJobNote,
    onSuccess: async (changed) => {
      onDone();
      showUndo(changed.note === null ? t("jobNote.toast.removed") : t("jobNote.toast.saved"), () =>
        changeJobNote({ id: job.id, note: job.note }),
      );
      await queryClient.invalidateQueries({ queryKey: projectsKey });
    },
  });

  return (
    // The sheet lays out the form's parts as its own, so the form itself takes no box.
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ id: job.id, note });
      }}
    >
      <div className="grid min-w-0 gap-0.5">
        <SheetTitle>
          {job.note === null ? t("jobNote.addTitle") : t("jobNote.editTitle")}
        </SheetTitle>
        <SheetDescription className="mt-0">{job.project.title}</SheetDescription>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={fieldId}>{t("jobNote.label")}</Label>
        <Input
          id={fieldId}
          value={note}
          maxLength={jobNoteMaxLength}
          onChange={(event) => setNote(event.target.value)}
          placeholder={t("jobNote.placeholder")}
          autoComplete="off"
          enterKeyHint="done"
          data-testid="job-note-input"
        />
      </div>
      {save.isError ? (
        <span role="alert" className="font-semibold text-[13px] text-destructive">
          {t("jobNote.failed")}
        </span>
      ) : null}
      <div className="grid gap-2">
        <Button type="submit" size="lg" disabled={save.isPending} data-testid="job-note-save">
          <Check aria-hidden="true" />
          {t("jobNote.save")}
        </Button>
        {job.note === null ? null : (
          <Button
            type="button"
            variant="ghost"
            disabled={save.isPending}
            onClick={() => save.mutate({ id: job.id, note: null })}
            data-testid="job-note-remove"
          >
            <Trash2 aria-hidden="true" />
            {t("jobNote.remove")}
          </Button>
        )}
      </div>
    </form>
  );
}

export function JobNoteSheet({ job, onClose }: { job: Job | undefined; onClose: () => void }) {
  // The sheet keeps showing the last job while it slides out after closing.
  const [shown, setShown] = useState(job);
  if (job !== undefined && job !== shown) {
    setShown(job);
  }
  return (
    <Sheet
      open={job !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <SheetContent data-testid="job-note-sheet">
        {/* The content unmounts once the sheet is closed, so every opening starts from the saved note. */}
        {shown ? <NoteForm job={shown} onDone={onClose} /> : null}
      </SheetContent>
    </Sheet>
  );
}
