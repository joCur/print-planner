import {
  type ExistingProject,
  type ImportError,
  type ImportedModel,
  type ImportedProfile,
  type ImportPreview,
  importPreviewRequestSchema,
  importRequestSchema,
  type ValidationError,
} from "@print-planner/contracts";
import {
  and,
  collectionProject,
  type Database,
  eq,
  file,
  inArray,
  printJob,
  project,
} from "@print-planner/db";
import { type ModelSource, ModelSourceError } from "@print-planner/importers";
import type { Storage } from "@print-planner/storage";
import { Hono } from "hono";
import { validator } from "hono/validator";
import {
  fileKey,
  findProjects,
  insertPlatesAndFilaments,
  ownsCollection,
  toProject,
} from "./project-rows.ts";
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
// finishes it, so both steps are limited, each on its own. A confirmation counts once however many
// profiles it adds: it costs MakerWorld one model and one cover request either way.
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
      // In the model's own order, so queued projects follow the order MakerWorld lists them in.
      const chosen = model.profiles.filter((profile) => body.profileIds.includes(profile.id));
      if (chosen.length !== body.profileIds.length) {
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

      // Projects from one model must still be told apart once several of them sit in a list.
      const titleOf = (profile: ImportedProfile) =>
        chosen.length === 1 ? model.title : `${model.title} – ${profile.title}`;
      // Each project owns its cover and deletes it with itself, so every one gets its own copy.
      const stored: { profile: ImportedProfile; fileId: string; key: string }[] = [];
      const { collectionId } = body;
      // Undefined when the collection is not the user's, or no longer there; nothing is created.
      let ids: string[] | undefined;
      try {
        for (const profile of chosen) {
          const fileId = crypto.randomUUID();
          const key = fileKey(userId, fileId);
          await storage.put(key, cover.bytes);
          stored.push({ profile, fileId, key });
        }
        ids = await db.transaction(async (tx) => {
          if (collectionId !== null && !(await ownsCollection(tx, userId, collectionId))) {
            return undefined;
          }
          const { importDestination } = await findSettings(tx, userId);
          const created: string[] = [];
          for (const { profile, fileId } of stored) {
            await tx.insert(file).values({
              id: fileId,
              userId,
              name: cover.name,
              size: cover.bytes.byteLength,
              mediaType: cover.mediaType,
            });
            const [row] = await tx
              .insert(project)
              .values({
                userId,
                title: titleOf(profile),
                notes: null,
                source: "makerworld",
                estimateOrigin: "makerworld",
                externalModelId: model.modelId,
                externalProfileId: profile.id,
                sourceUrl: body.url,
                coverFileId: fileId,
              })
              .returning({ id: project.id });
            if (!row) {
              throw new Error("Inserting the imported project returned no row");
            }
            await insertPlatesAndFilaments(tx, row.id, profile);
            if (collectionId !== null) {
              await tx.insert(collectionProject).values({ collectionId, projectId: row.id });
            } else if (importDestination === "queue") {
              await appendJobs(tx, userId, row.id, 1, null);
            }
            created.push(row.id);
          }
          return created;
        });
      } catch (error) {
        // Without their rows the stored covers would be unreachable, so they go too.
        await Promise.all(stored.map(({ key }) => storage.delete(key)));
        throw error;
      }
      if (ids === undefined) {
        await Promise.all(stored.map(({ key }) => storage.delete(key)));
        return c.body(null, 404);
      }
      const projects = await Promise.all(
        ids.map(async (id) => {
          const [row] = await findProjects(db, userId, { id });
          if (!row) {
            throw new Error(`Project ${id} vanished right after it was imported`);
          }
          return toProject(row);
        }),
      );
      return c.json(projects, 201);
    });
}
