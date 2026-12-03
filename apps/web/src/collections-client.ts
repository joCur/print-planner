import type { Collection } from "@print-planner/contracts";
import { queryOptions } from "@tanstack/react-query";
import { apiClient } from "./api-client.ts";
import { projectsKey } from "./projects-client.ts";

// Under the project keys, so that every change to projects or collections refreshes both: a
// collection shows its projects, and every project names its collection.
export const collectionsQuery = queryOptions({
  queryKey: [...projectsKey, "collections"],
  queryFn: async () => {
    const response = await apiClient.api.collections.$get();
    if (!response.ok) {
      throw new Error(`Loading collections failed with status ${response.status}`);
    }
    return response.json();
  },
});

// A name another collection already has is an expected answer the sheet explains, so it is
// returned rather than thrown; anything else is a fault.
export type Naming = { named: Collection } | { failure: "name_taken" };

export async function createCollection(name: string): Promise<Naming> {
  const response = await apiClient.api.collections.$post({ json: { name } });
  if (response.status === 201) {
    return { named: await response.json() };
  }
  if (response.status === 409) {
    return { failure: (await response.json()).error };
  }
  throw new Error(`Creating the collection failed with status ${response.status}`);
}

export async function renameCollection({
  id,
  name,
}: {
  id: string;
  name: string;
}): Promise<Naming> {
  const response = await apiClient.api.collections[":id"].$put({
    param: { id },
    json: { name },
  });
  if (response.status === 200) {
    return { named: await response.json() };
  }
  if (response.status === 409) {
    return { failure: (await response.json()).error };
  }
  throw new Error(`Renaming the collection failed with status ${response.status}`);
}

export async function deleteCollection(id: string) {
  const response = await apiClient.api.collections[":id"].$delete({ param: { id } });
  if (response.status !== 204) {
    throw new Error(`Deleting the collection failed with status ${response.status}`);
  }
}

export async function moveIntoCollection({
  collectionId,
  projectIds,
}: {
  collectionId: string;
  projectIds: string[];
}) {
  const response = await apiClient.api.collections[":id"].projects.$post({
    param: { id: collectionId },
    json: { projectIds },
  });
  if (response.status !== 204) {
    throw new Error(`Moving into the collection failed with status ${response.status}`);
  }
}

export async function takeOutOfCollection({
  collectionId,
  projectId,
}: {
  collectionId: string;
  projectId: string;
}) {
  const response = await apiClient.api.collections[":id"].projects[":projectId"].$delete({
    param: { id: collectionId, projectId },
  });
  if (response.status !== 204) {
    throw new Error(
      `Taking the project out of its collection failed with status ${response.status}`,
    );
  }
}

// Collections are listed by name, in the order the user's language sorts words.
export function byName(language: string) {
  const collator = new Intl.Collator(language, { sensitivity: "base", numeric: true });
  return (first: Collection, second: Collection) => collator.compare(first.name, second.name);
}
