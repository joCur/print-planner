import {
  type CoverError,
  coverMediaType,
  type Job,
  type Project,
  type ProjectDetail,
  projectRequestSchema,
  type QueueRequest,
  queueRequestSchema,
  type ValidationError,
} from "@print-planner/contracts";
import { and, type Database, eq, filament, file, plate, project } from "@print-planner/db";
import type { Storage } from "@print-planner/storage";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { validator } from "hono/validator";
import { z } from "zod";
import {
  coverKey,
  findProjects,
  insertPlatesAndFilaments,
  type Transaction,
  toProject,
} from "./project-rows.ts";
import { appendJobs, findJobs, findProjectJobs } from "./queue.ts";
import type { SessionVariables } from "./session.ts";

const projectId = z.uuid();

const projectRequest = validator("json", (value, c) => {
  const parsed = projectRequestSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

const coverRequest = validator("form", (value, c) => {
  const image = value.image;
  if (!(image instanceof File)) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return { image };
});

// Room for the multipart boundaries and part headers around the image itself.
const formOverheadBytes = 64 * 1024;

type CoverTarget = { found: false } | { found: true; manual: boolean; coverFileId: string | null };

// Locks the project's row, so two changes of the same cover cannot both replace the image that
// was there before.
async function lockCoverTarget(tx: Transaction, userId: string, id: string): Promise<CoverTarget> {
  const [row] = await tx
    .select({ source: project.source, coverFileId: project.coverFileId })
    .from(project)
    .where(and(eq(project.id, id), eq(project.userId, userId)))
    .for("update");
  if (!row) {
    return { found: false };
  }
  return { found: true, manual: row.source === "manual", coverFileId: row.coverFileId };
}

const queueRequest = validator("json", (value, c) => {
  const parsed = queueRequestSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

async function queueProject(
  db: Database,
  userId: string,
  id: string,
  { quantity, note }: QueueRequest,
) {
  return db.transaction(async (tx) => {
    const [owned] = await tx
      .select({ id: project.id })
      .from(project)
      .where(and(eq(project.id, id), eq(project.userId, userId)));
    if (!owned) {
      return undefined;
    }
    return appendJobs(tx, userId, owned.id, quantity, note);
  });
}

export function createIdeaRoutes(db: Database) {
  return new Hono<{ Variables: SessionVariables }>().get("/", async (c) => {
    const rows = await findProjects(db, c.get("userId"), { ideas: true });
    return c.json<Project[]>(rows.map(toProject));
  });
}

export function createProjectRoutes(db: Database, storage: Storage, uploadMaxBytes: number) {
  const tooLarge = { error: "too_large" } satisfies CoverError;
  const coverLimit = bodyLimit({
    maxSize: uploadMaxBytes + formOverheadBytes,
    onError: (c) => c.json(tooLarge, 413),
  });

  return (
    new Hono<{ Variables: SessionVariables }>()
      .get("/", async (c) => {
        const rows = await findProjects(db, c.get("userId"));
        return c.json<Project[]>(rows.map(toProject));
      })
      .get("/:id", async (c) => {
        const id = projectId.safeParse(c.req.param("id"));
        if (!id.success) {
          return c.body(null, 404);
        }
        const userId = c.get("userId");
        const [row] = await findProjects(db, userId, { id: id.data });
        if (!row) {
          return c.body(null, 404);
        }
        const jobs = await findProjectJobs(db, userId, row.id);
        return c.json<ProjectDetail, 200>({ ...toProject(row), jobs }, 200);
      })
      .get("/:id/cover", async (c) => {
        const id = projectId.safeParse(c.req.param("id"));
        if (!id.success) {
          return c.body(null, 404);
        }
        const userId = c.get("userId");
        const [cover] = await db
          .select({ id: file.id, mediaType: file.mediaType })
          .from(project)
          .innerJoin(file, eq(file.id, project.coverFileId))
          .where(and(eq(project.id, id.data), eq(project.userId, userId)));
        if (!cover) {
          return c.body(null, 404);
        }
        const bytes = await storage.read(coverKey(userId, cover.id));
        return c.body(bytes, 200, {
          "content-type": cover.mediaType,
          "cache-control": "private, max-age=86400",
          "x-content-type-options": "nosniff",
        });
      })
      // A manual project's image; an imported project keeps the one from MakerWorld. The image is
      // stored before its row is written, and removed again if the row cannot be.
      .put("/:id/cover", coverLimit, coverRequest, async (c) => {
        const id = projectId.safeParse(c.req.param("id"));
        if (!id.success) {
          return c.body(null, 404);
        }
        const userId = c.get("userId");
        const { image } = c.req.valid("form");
        if (image.size > uploadMaxBytes) {
          return c.json(tooLarge, 413);
        }
        const bytes = new Uint8Array(await image.arrayBuffer());
        const mediaType = coverMediaType(bytes);
        if (mediaType === undefined) {
          return c.json({ error: "unsupported_type" } satisfies CoverError, 415);
        }
        const fileId = crypto.randomUUID();
        const key = coverKey(userId, fileId);
        await storage.put(key, bytes);
        let target: CoverTarget;
        try {
          target = await db.transaction(async (tx) => {
            const locked = await lockCoverTarget(tx, userId, id.data);
            if (!locked.found || !locked.manual) {
              return locked;
            }
            await tx
              .insert(file)
              .values({ id: fileId, userId, name: image.name, size: bytes.byteLength, mediaType });
            await tx
              .update(project)
              .set({ coverFileId: fileId, updatedAt: new Date() })
              .where(eq(project.id, id.data));
            if (locked.coverFileId) {
              await tx.delete(file).where(eq(file.id, locked.coverFileId));
            }
            return locked;
          });
        } catch (error) {
          await storage.delete(key);
          throw error;
        }
        if (!target.found || !target.manual) {
          await storage.delete(key);
          return target.found
            ? c.json({ error: "imported_project" } satisfies CoverError, 409)
            : c.body(null, 404);
        }
        if (target.coverFileId) {
          await storage.delete(coverKey(userId, target.coverFileId));
        }
        const [row] = await findProjects(db, userId, { id: id.data });
        if (!row) {
          throw new Error(`Project ${id.data} vanished right after its cover was stored`);
        }
        return c.json(toProject(row), 200);
      })
      .delete("/:id/cover", async (c) => {
        const id = projectId.safeParse(c.req.param("id"));
        if (!id.success) {
          return c.body(null, 404);
        }
        const userId = c.get("userId");
        const target = await db.transaction(async (tx) => {
          const locked = await lockCoverTarget(tx, userId, id.data);
          if (locked.found && locked.manual && locked.coverFileId) {
            await tx
              .update(project)
              .set({ coverFileId: null, updatedAt: new Date() })
              .where(eq(project.id, id.data));
            await tx.delete(file).where(eq(file.id, locked.coverFileId));
          }
          return locked;
        });
        if (!target.found) {
          return c.body(null, 404);
        }
        if (!target.manual) {
          return c.json({ error: "imported_project" } satisfies CoverError, 409);
        }
        if (target.coverFileId) {
          await storage.delete(coverKey(userId, target.coverFileId));
        }
        return c.body(null, 204);
      })
      .post("/", projectRequest, async (c) => {
        const body = c.req.valid("json");
        const id = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(project)
            .values({
              userId: c.get("userId"),
              title: body.title,
              notes: body.notes,
              sourceUrl: body.link,
              source: "manual",
              estimateOrigin: "manual",
            })
            .returning({ id: project.id });
          if (!created) {
            throw new Error("Inserting the project returned no row");
          }
          await insertPlatesAndFilaments(tx, created.id, body);
          return created.id;
        });
        const [row] = await findProjects(db, c.get("userId"), { id });
        if (!row) {
          throw new Error(`Project ${id} vanished right after it was created`);
        }
        return c.json(toProject(row), 201);
      })
      // Saving replaces title, notes, link, plates and filaments as a whole, like the form that sends
      // them. An imported project keeps the MakerWorld page it came from as its link.
      .put("/:id", projectRequest, async (c) => {
        const id = projectId.safeParse(c.req.param("id"));
        if (!id.success) {
          return c.body(null, 404);
        }
        const body = c.req.valid("json");
        const userId = c.get("userId");
        const updated = await db.transaction(async (tx) => {
          const [row] = await tx
            .update(project)
            .set({ title: body.title, notes: body.notes, updatedAt: new Date() })
            .where(and(eq(project.id, id.data), eq(project.userId, userId)))
            .returning({ id: project.id });
          if (!row) {
            return false;
          }
          await tx
            .update(project)
            .set({ sourceUrl: body.link })
            .where(and(eq(project.id, row.id), eq(project.source, "manual")));
          await tx.delete(plate).where(eq(plate.projectId, row.id));
          await tx.delete(filament).where(eq(filament.projectId, row.id));
          await insertPlatesAndFilaments(tx, row.id, body);
          return true;
        });
        if (!updated) {
          return c.body(null, 404);
        }
        const [row] = await findProjects(db, userId, { id: id.data });
        if (!row) {
          throw new Error(`Project ${id.data} vanished right after it was updated`);
        }
        return c.json(toProject(row), 200);
      })
      .delete("/:id", async (c) => {
        const id = projectId.safeParse(c.req.param("id"));
        if (!id.success) {
          return c.body(null, 404);
        }
        const userId = c.get("userId");
        // Plates, filaments and print jobs go with the project through their foreign keys; the
        // cover's row is removed here and its bytes once the rows are gone for good.
        const deleted = await db.transaction(async (tx) => {
          const [row] = await tx
            .delete(project)
            .where(and(eq(project.id, id.data), eq(project.userId, userId)))
            .returning({ coverFileId: project.coverFileId });
          if (row?.coverFileId) {
            await tx.delete(file).where(eq(file.id, row.coverFileId));
          }
          return row;
        });
        if (!deleted) {
          return c.body(null, 404);
        }
        if (deleted.coverFileId) {
          await storage.delete(coverKey(userId, deleted.coverFileId));
        }
        return c.body(null, 204);
      })
      .post("/:id/jobs", queueRequest, async (c) => {
        const id = projectId.safeParse(c.req.param("id"));
        if (!id.success) {
          return c.body(null, 404);
        }
        const userId = c.get("userId");
        const created = await queueProject(db, userId, id.data, c.req.valid("json"));
        if (!created) {
          return c.body(null, 404);
        }
        return c.json<Job[]>(await findJobs(db, userId, { ids: created }), 201);
      })
  );
}
