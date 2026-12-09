import {
  type ImportError,
  type ImportPreview,
  type ImportRequest,
  type JobStatusChange,
  type Project,
  type ProjectCreateRequest,
  type ProjectRequest,
  type ThreemfAttachment,
  type ThreemfError,
  threemfLinkLifetimeMinutes,
} from "@print-planner/contracts";
import { queryOptions } from "@tanstack/react-query";
import { notFound } from "@tanstack/react-router";
import { apiClient } from "./api-client.ts";

// Every project query key starts with this one, so a change to any project refreshes all views.
export const projectsKey = ["projects"] as const;

export const ideasQuery = queryOptions({
  queryKey: [...projectsKey, "ideas"],
  queryFn: async () => {
    const response = await apiClient.api.ideas.$get();
    if (!response.ok) {
      throw new Error(`Loading ideas failed with status ${response.status}`);
    }
    return response.json();
  },
});

export const queueQuery = queryOptions({
  queryKey: [...projectsKey, "queue"],
  queryFn: async () => {
    const response = await apiClient.api.queue.$get();
    if (!response.ok) {
      throw new Error(`Loading the queue failed with status ${response.status}`);
    }
    return response.json();
  },
});

export const printedQuery = queryOptions({
  queryKey: [...projectsKey, "printed"],
  queryFn: async () => {
    const response = await apiClient.api.printed.$get();
    if (!response.ok) {
      throw new Error(`Loading printed jobs failed with status ${response.status}`);
    }
    return response.json();
  },
});

export async function createProject(project: ProjectCreateRequest) {
  const response = await apiClient.api.projects.$post({ json: project });
  if (response.status === 201) {
    return response.json();
  }
  throw new Error(`Creating the project failed with status ${response.status}`);
}

export function projectQuery(id: string) {
  return queryOptions({
    queryKey: [...projectsKey, id],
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

// The upload limit is configured on the server and changes only with a restart.
export const uploadLimitQuery = queryOptions({
  queryKey: ["upload-limit"],
  queryFn: async () => {
    const response = await apiClient.api["upload-limit"].$get();
    if (!response.ok) {
      throw new Error(`Loading the upload limit failed with status ${response.status}`);
    }
    return response.json();
  },
  staleTime: Number.POSITIVE_INFINITY,
});

// What saving the form does to a project's image.
export type CoverChange = { kind: "keep" } | { kind: "remove" } | { kind: "replace"; file: File };

export async function changeCover(id: string, change: CoverChange) {
  if (change.kind === "replace") {
    const response = await apiClient.api.projects[":id"].cover.$put({
      param: { id },
      form: { image: change.file },
    });
    if (response.status !== 200) {
      throw new Error(`Storing the image failed with status ${response.status}`);
    }
  }
  if (change.kind === "remove") {
    const response = await apiClient.api.projects[":id"].cover.$delete({ param: { id } });
    if (response.status !== 204) {
      throw new Error(`Removing the image failed with status ${response.status}`);
    }
  }
}

export type ThreemfFailure = ThreemfError["error"];

// A refused file is an expected answer the page explains, so it is returned rather than thrown;
// anything else is a fault.
export async function attachThreemf(
  id: string,
  upload: File,
): Promise<{ attached: ThreemfAttachment } | { failure: ThreemfFailure }> {
  const response = await apiClient.api.projects[":id"].threemf.$put({
    param: { id },
    form: { threemf: upload },
  });
  if (response.status === 200) {
    return { attached: await response.json() };
  }
  if (response.status === 413 || response.status === 415 || response.status === 422) {
    return { failure: (await response.json()).error };
  }
  throw new Error(`Attaching the 3MF failed with status ${response.status}`);
}

export function threemfHref(projectId: string): string {
  return `/api/projects/${projectId}/threemf`;
}

// Renewed well within its lifetime, so the link on the page still works when it is opened.
const threemfLinkRenewalMs = (threemfLinkLifetimeMinutes * 60 * 1000) / 3;

export function threemfLinkQuery(projectId: string) {
  return queryOptions({
    queryKey: [...projectsKey, projectId, "threemf-link"],
    queryFn: async () => {
      const response = await apiClient.api.projects[":id"].threemf.link.$get({
        param: { id: projectId },
      });
      if (response.status !== 200) {
        throw new Error(`Loading the Bambu Studio link failed with status ${response.status}`);
      }
      return response.json();
    },
    staleTime: threemfLinkRenewalMs,
    refetchInterval: threemfLinkRenewalMs,
  });
}

export async function deleteProject(id: string) {
  const response = await apiClient.api.projects[":id"].$delete({ param: { id } });
  if (response.status !== 204) {
    throw new Error(`Deleting the project failed with status ${response.status}`);
  }
}

export async function queueProject({
  id,
  quantity,
  note,
}: {
  id: string;
  quantity: number;
  note: string | null;
}) {
  const response = await apiClient.api.projects[":id"].jobs.$post({
    param: { id },
    json: { quantity, note },
  });
  if (response.status === 201) {
    return response.json();
  }
  throw new Error(`Queuing the project failed with status ${response.status}`);
}

export async function reorderQueue(jobIds: string[]) {
  const response = await apiClient.api.queue.$put({ json: { jobIds } });
  if (response.status === 200) {
    return response.json();
  }
  throw new Error(`Reordering the queue failed with status ${response.status}`);
}

export async function changeJobStatus({
  id,
  status,
}: {
  id: string;
  status: JobStatusChange["status"];
}) {
  const response = await apiClient.api.jobs[":id"].$patch({ param: { id }, json: { status } });
  if (response.status === 200) {
    return response.json();
  }
  throw new Error(`Changing the job status failed with status ${response.status}`);
}

export async function changeJobNote({ id, note }: { id: string; note: string | null }) {
  const response = await apiClient.api.jobs[":id"].note.$put({ param: { id }, json: { note } });
  if (response.status === 200) {
    return response.json();
  }
  throw new Error(`Changing the job note failed with status ${response.status}`);
}

export async function removeJob(id: string) {
  const response = await apiClient.api.jobs[":id"].$delete({ param: { id } });
  if (response.status !== 204) {
    throw new Error(`Removing the job failed with status ${response.status}`);
  }
}

// Where a job stood in the queue before it left, so undoing can put it back there.
export type QueuePlace = {
  id: string;
  projectId: string;
  status: "queued" | "in_progress";
  note: string | null;
  index: number;
};

// The queue may have changed since, so the job goes back to its old index among the jobs that are
// there now.
async function moveToIndex(id: string, index: number) {
  const response = await apiClient.api.queue.$get();
  if (!response.ok) {
    throw new Error(`Loading the queue failed with status ${response.status}`);
  }
  const ids = (await response.json()).map((job) => job.id).filter((jobId) => jobId !== id);
  ids.splice(index, 0, id);
  await reorderQueue(ids);
}

// A done job going back to the queue lands at its end, so it is moved to its old place after.
export async function undoMarkDone(place: QueuePlace) {
  await changeJobStatus({ id: place.id, status: "queued" });
  if (place.status === "in_progress") {
    await changeJobStatus({ id: place.id, status: "in_progress" });
  }
  await moveToIndex(place.id, place.index);
}

// A removed job is gone, so a new job of the same project, with the same note, takes its place.
export async function undoRemoveJob(place: QueuePlace) {
  const [job] = await queueProject({ id: place.projectId, quantity: 1, note: place.note });
  if (job === undefined) {
    throw new Error(`Queuing project ${place.projectId} again created no job`);
  }
  if (place.status === "in_progress") {
    await changeJobStatus({ id: job.id, status: "in_progress" });
  }
  await moveToIndex(job.id, place.index);
}

export async function removeJobs(ids: string[]) {
  await Promise.all(ids.map(removeJob));
}

export type ImportFailure = ImportError["error"];

// Failures that are no fault of the link: MakerWorld did not deliver, or the user has to wait.
// The project is then added by hand instead.
export type ImportFallback = Extract<ImportFailure, "import_failed" | "rate_limited">;

export function needsFallback(failure: ImportFailure): failure is ImportFallback {
  return failure === "import_failed" || failure === "rate_limited";
}

// A refused or failed import is an expected answer the page explains, so it is returned rather
// than thrown; anything else is a fault.
export async function previewImport(
  url: string,
): Promise<{ preview: ImportPreview } | { failure: ImportFailure }> {
  const response = await apiClient.api.imports.preview.$post({ json: { url } });
  if (response.status === 200) {
    return { preview: await response.json() };
  }
  if (
    response.status === 400 ||
    response.status === 404 ||
    response.status === 429 ||
    response.status === 502
  ) {
    const body = await response.json();
    if ("error" in body && body.error !== "validation_failed") {
      return { failure: body.error };
    }
  }
  throw new Error(`Loading the model failed with status ${response.status}`);
}

export async function importProject(
  request: ImportRequest,
): Promise<{ projects: Project[] } | { fallback: ImportFallback }> {
  const response = await apiClient.api.imports.$post({ json: request });
  if (response.status === 201) {
    return { projects: await response.json() };
  }
  if (response.status === 429 || response.status === 502) {
    const body = await response.json();
    if (needsFallback(body.error)) {
      return { fallback: body.error };
    }
  }
  throw new Error(`Importing the model failed with status ${response.status}`);
}
