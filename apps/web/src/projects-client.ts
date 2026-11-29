import type { CreateProjectRequest } from "@print-planner/contracts";
import { queryOptions } from "@tanstack/react-query";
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

export async function createProject(project: CreateProjectRequest) {
  const response = await apiClient.api.projects.$post({ json: project });
  if (response.status === 201) {
    return response.json();
  }
  throw new Error(`Creating the project failed with status ${response.status}`);
}
