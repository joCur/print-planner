import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ProjectForm } from "./project-form.tsx";
import { createProject, projectsQuery } from "./projects-client.ts";

export function AddProjectPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: createProject,
    onSuccess: async (project) => {
      await queryClient.invalidateQueries({ queryKey: projectsQuery.queryKey });
      await navigate({ to: "/ideas", state: { savedProjectId: project.id } });
    },
  });

  return (
    <ProjectForm
      heading={t("projectForm.addTitle")}
      submitLabel={t("projectForm.save")}
      onSave={(request) => save.mutate(request)}
      isSaving={save.isPending}
      saveFailed={save.isError}
    />
  );
}
