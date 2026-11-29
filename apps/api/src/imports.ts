import {
  type ExistingProject,
  type ImportError,
  type ImportedModel,
  type ImportPreview,
  importPreviewRequestSchema,
  importRequestSchema,
  type ValidationError,
} from "@print-planner/contracts";
import { and, type Database, eq, file, inArray, printJob, project } from "@print-planner/db";
import { type ModelSource, ModelSourceError } from "@print-planner/importers";
import type { Storage } from "@print-planner/storage";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { coverKey, findProjects, insertPlatesAndFilaments, toProject } from "./project-rows.ts";
import { appendJobs, queueStatuses } from "./queue.ts";
import { createRateLimit } from "./rate-limit.ts";
import type { SessionVariables } from "./session.ts";
import { findSettings } from "./settings.ts";

const previewRequest = validator("json", (value, c) => {
  const parsed = importPreviewRequestSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

const importRequest = validator("json", (value, c) => {
  const parsed = importRequestSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

type Fetched =
  | { model: ImportedModel; profileId: string | null }
  | { error: ImportError["error"]; status: 400 | 404 | 502 };

// The link is only parsed; the source is asked for the model id it contains, never for the link.
async function fetchFromLink(source: ModelSource, url: string): Promise<Fetched> {
  const reference = source.parseUrl(url);
  if (!reference) {
    return { error: "invalid_url", status: 400 };
  }
  try {
    const model = await source.fetchModel(reference.modelId);
    if (!model) {
      return { error: "model_not_found", status: 404 };
    }
    return { model, profileId: reference.profileId };
  } catch (error) {
    if (error instanceof ModelSourceError) {
      console.error(error);
      return { error: "import_failed", status: 502 };
    }
    throw error;
  }
}

// Duplicates are the same user's projects from the same source with the same external model id.
// The newest one is reported, together with where it stands now.
async function findExisting(
  db: Database,
  userId: string,
  modelId: string,
): Promise<ExistingProject | null> {
  const found = await db.query.project.findFirst({
    columns: { id: true, title: true },
    where: (row, { and, eq }) =>
      and(eq(row.userId, userId), eq(row.source, "makerworld"), eq(row.externalModelId, modelId)),
    orderBy: (row, { desc }) => [desc(row.createdAt)],
    with: { jobs: { columns: { status: true } } },
  });
  if (!found) {
    return null;
  }
  if (found.jobs.some((job) => job.status !== "done")) {
    const queue = await db
      .select({ projectId: printJob.projectId })
      .from(printJob)
      .where(and(eq(printJob.userId, userId), inArray(printJob.status, queueStatuses)))
      .orderBy(printJob.position);
    const index = queue.findIndex((job) => job.projectId === found.id);
    if (index !== -1) {
      return { title: found.title, place: { view: "queue", position: index + 1 } };
    }
  }
  return { title: found.title, place: { view: found.jobs.length > 0 ? "printed" : "ideas" } };
}

// Each user may start 20 imports in 10 minutes. Loading a preview starts one and confirming it
// finishes it, so both steps are limited, each on its own.
const importLimit = { limit: 20, windowMs: 10 * 60 * 1000 };

function rateLimited(retryAfterSeconds: number) {
  return {
    body: { error: "rate_limited" } satisfies ImportError,
    headers: { "retry-after": String(retryAfterSeconds) },
  };
}

export function createImportRoutes(
  db: Database,
  source: ModelSource,
  storage: Storage,
  now: () => number,
) {
  const previewLimit = createRateLimit({ ...importLimit, now });
  const confirmLimit = createRateLimit({ ...importLimit, now });

  return new Hono<{ Variables: SessionVariables }>()
    .post("/preview", previewRequest, async (c) => {
      const wait = previewLimit.attempt(c.get("userId"));
      if (wait !== undefined) {
        const refused = rateLimited(wait);
        return c.json(refused.body, 429, refused.headers);
      }
      const fetched = await fetchFromLink(source, c.req.valid("json").url);
      if ("error" in fetched) {
        return c.json({ error: fetched.error } satisfies ImportError, fetched.status);
      }
      const { model, profileId } = fetched;
      const named = model.profiles.some((profile) => profile.id === profileId);
      const preview: ImportPreview = {
        ...model,
        selectedProfileId: named ? profileId : null,
        existing: await findExisting(db, c.get("userId"), model.modelId),
      };
      return c.json(preview, 200);
    })
    .post("/", importRequest, async (c) => {
      const body = c.req.valid("json");
      const userId = c.get("userId");
      const wait = confirmLimit.attempt(userId);
      if (wait !== undefined) {
        const refused = rateLimited(wait);
        return c.json(refused.body, 429, refused.headers);
      }
      const fetched = await fetchFromLink(source, body.url);
      if ("error" in fetched) {
        return c.json({ error: fetched.error } satisfies ImportError, fetched.status);
      }
      const { model } = fetched;
      const profile = model.profiles.find((candidate) => candidate.id === body.profileId);
      if (!profile) {
        return c.json({ error: "profile_not_found" } satisfies ImportError, 404);
      }

      let cover: Awaited<ReturnType<ModelSource["fetchCover"]>>;
      try {
        cover = await source.fetchCover(model);
      } catch (error) {
        if (error instanceof ModelSourceError) {
          console.error(error);
          return c.json({ error: "import_failed" } satisfies ImportError, 502);
        }
        throw error;
      }

      const fileId = crypto.randomUUID();
      const key = coverKey(userId, fileId);
      await storage.put(key, cover.bytes);
      let id: string;
      try {
        id = await db.transaction(async (tx) => {
          await tx.insert(file).values({
            id: fileId,
            userId,
            name: cover.name,
            size: cover.bytes.byteLength,
            mediaType: cover.mediaType,
          });
          const [created] = await tx
            .insert(project)
            .values({
              userId,
              title: model.title,
              notes: null,
              source: "makerworld",
              estimateOrigin: "makerworld",
              externalModelId: model.modelId,
              externalProfileId: profile.id,
              sourceUrl: body.url,
              coverFileId: fileId,
            })
            .returning({ id: project.id });
          if (!created) {
            throw new Error("Inserting the imported project returned no row");
          }
          await insertPlatesAndFilaments(tx, created.id, profile);
          const { importDestination } = await findSettings(tx, userId);
          if (importDestination === "queue") {
            await appendJobs(tx, userId, created.id, 1);
          }
          return created.id;
        });
      } catch (error) {
        // Without its row the stored cover would be unreachable, so it goes too.
        await storage.delete(key);
        throw error;
      }
      const [row] = await findProjects(db, userId, { id });
      if (!row) {
        throw new Error(`Project ${id} vanished right after it was imported`);
      }
      return c.json(toProject(row), 201);
    });
}
