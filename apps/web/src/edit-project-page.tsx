import type { ProjectRequest } from "@print-planner/contracts";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ProjectForm } from "./project-form.tsx";
import {
  type CoverChange,
  changeCover,
  projectQuery,
  projectsKey,
  updateProject,
} from "./projects-client.ts";

const editRoute = getRouteApi("/app/projects/$projectId/edit");

export function EditProjectPage() {
  const { t } = useTranslation();
  const { projectId } = editRoute.useParams();
  const { from } = editRoute.useSearch();
  const { data: project } = useSuspenseQuery(projectQuery(projectId));
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: async ({ request, cover }: { request: ProjectRequest; cover: CoverChange }) => {
      const saved = await updateProject({ id: project.id, project: request });
      await changeCover(saved.id, cover);
      return saved;
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: projectsKey });
      // Returning to the project replaces the form in the history, so going back skips the form.
      await (from === "project"
        ? navigate({ to: "/projects/$projectId", params: { projectId: saved.id }, replace: true })
        : navigate({ to: "/ideas", state: { savedProjectIds: [saved.id] } }));
    },
  });

  return (
    <ProjectForm
      project={project}
      heading={t("projectForm.editTitle")}
      submitLabel={t("projectForm.saveChanges")}
      onSave={(request, cover) => save.mutate({ request, cover })}
      isSaving={save.isPending}
      saveFailed={save.isError}
      returnToProject={from === "project" ? project.id : undefined}
    />
  );
}
