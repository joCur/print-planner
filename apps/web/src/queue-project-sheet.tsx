import { jobNoteMaxLength, maxQueueQuantity, type Project } from "@print-planner/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ListPlus, Minus, Plus } from "lucide-react";
import { motion } from "motion/react";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { coverIn, flyToArea, projectColor } from "./celebrate.ts";
import { Button } from "./components/ui/button.tsx";
import { Input } from "./components/ui/input.tsx";
import { Label } from "./components/ui/label.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./components/ui/sheet.tsx";
import { formatDuration } from "./format.ts";
import { ProjectCover } from "./project-cover.tsx";
import { projectsKey, queueProject, removeJobs } from "./projects-client.ts";
import { useUndoToast } from "./toasts.tsx";

const numberPop = { duration: 0.3, ease: [0.34, 1.56, 0.64, 1] } as const;

function QuantityForm({ project, onDone }: { project: Project; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const showUndo = useUndoToast();
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const noteId = useId();
  const heading = useRef<HTMLDivElement>(null);
  const queue = useMutation({
    mutationFn: queueProject,
    onSuccess: async (jobs) => {
      flyToArea(coverIn(heading.current), "queue", projectColor(project.filaments));
      onDone();
      showUndo(t("queueSheet.toast.queued", { count: jobs.length }), () =>
        removeJobs(jobs.map((job) => job.id)),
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
        queue.mutate({ id: project.id, quantity, note });
      }}
    >
      <div ref={heading} className="flex items-center gap-3">
        <ProjectCover project={project} className="size-14 flex-none rounded-[14px]" />
        <div className="grid min-w-0 gap-0.5">
          <SheetTitle className="truncate">{t("queueSheet.title")}</SheetTitle>
          <SheetDescription className="mt-0">{project.title}</SheetDescription>
        </div>
      </div>
      <div className="flex items-center justify-between rounded-[14px] bg-surface-2 p-2 shadow-[inset_0_0_0_1px_var(--pp-line)]">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-12 rounded-[14px] bg-surface-3 text-foreground hover:bg-surface-3 pointer-coarse:size-12"
          disabled={quantity <= 1}
          onClick={() => setQuantity((current) => current - 1)}
          aria-label={t("queueSheet.decrease")}
          data-testid="queue-decrease"
        >
          <Minus aria-hidden="true" />
        </Button>
        <output
          className="grid min-w-16 justify-items-center"
          aria-live="polite"
          aria-label={t("queueSheet.quantity")}
          data-testid="queue-quantity"
          data-quantity={quantity}
        >
          <motion.span
            key={quantity}
            initial={{ scale: 0.6, opacity: 0.3 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={numberPop}
            className="font-bold font-display text-[40px] leading-none"
          >
            {quantity}
          </motion.span>
        </output>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-12 rounded-[14px] bg-surface-3 text-foreground hover:bg-surface-3 pointer-coarse:size-12"
          disabled={quantity >= maxQueueQuantity}
          onClick={() => setQuantity((current) => current + 1)}
          aria-label={t("queueSheet.increase")}
          data-testid="queue-increase"
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>
      {project.totalMinutes > 0 ? (
        <p className="m-0 text-center text-[14px] text-ink-2">
          {t("queueSheet.sum", {
            quantity,
            each: formatDuration(t, project.totalMinutes),
            total: formatDuration(t, quantity * project.totalMinutes),
          })}
        </p>
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor={noteId}>
          {t("jobNote.label")}{" "}
          <span className="font-normal text-ink-3">{t("projectForm.optional")}</span>
        </Label>
        <Input
          id={noteId}
          value={note}
          maxLength={jobNoteMaxLength}
          onChange={(event) => setNote(event.target.value)}
          placeholder={t("jobNote.placeholder")}
          autoComplete="off"
          enterKeyHint="go"
          data-testid="queue-note"
        />
        {quantity > 1 ? (
          <span className="text-[12.5px] text-ink-3">{t("queueSheet.noteForAll")}</span>
        ) : null}
      </div>
      {queue.isError ? (
        <span role="alert" className="font-semibold text-[13px] text-destructive">
          {t("queueSheet.failed")}
        </span>
      ) : null}
      <Button type="submit" size="lg" disabled={queue.isPending} data-testid="queue-confirm">
        <ListPlus aria-hidden="true" />
        {t("queueSheet.confirm", { count: quantity })}
      </Button>
    </form>
  );
}

export function QueueProjectSheet({
  project,
  onClose,
}: {
  project: Project | undefined;
  onClose: () => void;
}) {
  // The sheet keeps showing the last project while it slides out after closing.
  const [shown, setShown] = useState(project);
  if (project !== undefined && project !== shown) {
    setShown(project);
  }
  return (
    <Sheet
      open={project !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <SheetContent data-testid="queue-sheet">
        {/* The content unmounts once the sheet is closed, so every opening starts at one copy. */}
        {shown ? <QuantityForm project={shown} onDone={onClose} /> : null}
      </SheetContent>
    </Sheet>
  );
}
