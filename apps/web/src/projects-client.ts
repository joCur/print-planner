import type { ProjectRequest } from "@print-planner/contracts";
import { queryOptions } from "@tanstack/react-query";
import { notFound } from "@tanstack/react-router";
import { apiClient } from "./api-client.ts";

export const projectsQuery = queryOptions({
  queryKey: ["projects"],
  queryFn: async () => {
    const response = await apiClient.api.projects.$get();
    if (!response.ok) {
      throw new Error(`Loading projects failed with status ${response.status}`);
    }
    return response.json();
  },
});

export async function createProject(project: ProjectRequest) {
  const response = await apiClient.api.projects.$post({ json: project });
  if (response.status === 201) {
    return response.json();
  }
  throw new Error(`Creating the project failed with status ${response.status}`);
}

export function projectQuery(id: string) {
  return queryOptions({
    queryKey: ["projects", id],
    queryFn: async () => {
      const response = await apiClient.api.projects[":id"].$get({ param: { id } });
      // The typed client knows only the route's own answers, not the session check's 401.
      const { status } = response;
      if (status === 404) {
        throw notFound();
      }
      if (!response.ok) {
        throw new Error(`Loading the project failed with status ${status}`);
      }
      return response.json();
    },
  });
}

export async function updateProject({ id, project }: { id: string; project: ProjectRequest }) {
  const response = await apiClient.api.projects[":id"].$put({ param: { id }, json: project });
  if (response.status === 200) {
    return response.json();
  }
  throw new Error(`Saving the project failed with status ${response.status}`);
}

export async function deleteProject(id: string) {
  const response = await apiClient.api.projects[":id"].$delete({ param: { id } });
  if (response.status !== 204) {
    throw new Error(`Deleting the project failed with status ${response.status}`);
  }
}
