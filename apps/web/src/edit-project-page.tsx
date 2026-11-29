import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ProjectForm } from "./project-form.tsx";
import { projectQuery, projectsQuery, updateProject } from "./projects-client.ts";

const editRoute = getRouteApi("/app/projects/$projectId/edit");

export function EditProjectPage() {
  const { t } = useTranslation();
  const { projectId } = editRoute.useParams();
  const { data: project } = useSuspenseQuery(projectQuery(projectId));
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: updateProject,
    onSuccess: async (saved) => {
      // The list key prefixes the project's own key, so this refreshes both.
      await queryClient.invalidateQueries({ queryKey: projectsQuery.queryKey });
      await navigate({ to: "/ideas", state: { savedProjectId: saved.id } });
    },
  });

  return (
    <ProjectForm
      project={project}
      heading={t("projectForm.editTitle")}
      submitLabel={t("projectForm.saveChanges")}
      onSave={(request) => save.mutate({ id: project.id, project: request })}
      isSaving={save.isPending}
      saveFailed={save.isError}
    />
  );
}
