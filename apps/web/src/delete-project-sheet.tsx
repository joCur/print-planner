import type { Project } from "@print-planner/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./components/ui/button.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./components/ui/sheet.tsx";
import { deleteProject, projectQuery, projectsKey } from "./projects-client.ts";

// Deleting removes the project's rows and its cover file at once, so it asks first instead of
// offering to undo. The lists are fresh again before onDeleted runs, so a page that leaves for one
// of them never shows the deleted project there; the deleted project's own query is dropped, not
// asked for again.
export function DeleteProjectSheet({
  project,
  onClose,
  onDeleted,
}: {
  project: Project | undefined;
  onClose: () => void;
  onDeleted?: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: deleteProject,
    onSuccess: async (_result, id) => {
      const { queryKey } = projectQuery(id);
      onClose();
      await queryClient.invalidateQueries({
        queryKey: projectsKey,
        refetchType: "all",
        predicate: (query) => query.queryKey[1] !== queryKey[1],
      });
      await onDeleted?.();
      queryClient.removeQueries({ queryKey, exact: true });
    },
  });

  return (
    <Sheet
      open={project !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          remove.reset();
          onClose();
        }
      }}
    >
      <SheetContent data-testid="delete-project-dialog">
        <SheetTitle>{t("project.deleteDialog.title")}</SheetTitle>
        <SheetDescription className="mt-[-8px] whitespace-normal text-[14px] text-ink-2">
          {t("project.deleteDialog.description", { title: project?.title ?? "" })}
        </SheetDescription>
        {remove.isError ? (
          <span role="alert" className="font-semibold text-[13px] text-destructive">
            {t("project.deleteDialog.failed")}
          </span>
        ) : null}
        <div className="flex justify-end gap-2.5">
          <Button variant="secondary" onClick={onClose}>
            {t("project.deleteDialog.cancel")}
          </Button>
          <Button
            variant="destructive"
            disabled={remove.isPending || project === undefined}
            onClick={() => {
              if (project) {
                remove.mutate(project.id);
              }
            }}
            data-testid="delete-project-confirm"
          >
            <Trash2 aria-hidden="true" />
            {t("project.deleteDialog.confirm")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
