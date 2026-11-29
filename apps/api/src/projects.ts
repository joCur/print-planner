import {
  type Job,
  type Project,
  projectRequestSchema,
  queueRequestSchema,
  type ValidationError,
} from "@print-planner/contracts";
import {
  and,
  type Database,
  eq,
  filament,
  file,
  max,
  plate,
  printJob,
  project,
  user,
} from "@print-planner/db";
import type { Storage } from "@print-planner/storage";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";
import { coverKey, findProjects, insertPlatesAndFilaments, toProject } from "./project-rows.ts";
import { findJobs } from "./queue.ts";
import type { SessionVariables } from "./session.ts";

const projectId = z.uuid();

const projectRequest = validator("json", (value, c) => {
  const parsed = projectRequestSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

const queueRequest = validator("json", (value, c) => {
  const parsed = queueRequestSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

// Queuing appends: the jobs take the positions after the user's highest one, in one block.
async function queueProject(db: Database, userId: string, id: string, quantity: number) {
  return db.transaction(async (tx) => {
    // Holding the user's row serialises concurrent queuing, so two requests never share positions.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    const [owned] = await tx
      .select({ id: project.id })
      .from(project)
      .where(and(eq(project.id, id), eq(project.userId, userId)));
    if (!owned) {
      return undefined;
    }
    const [highest] = await tx
      .select({ position: max(printJob.position) })
      .from(printJob)
      .where(eq(printJob.userId, userId));
    const first = (highest?.position ?? 0) + 1;
    const created = await tx
      .insert(printJob)
      .values(
        Array.from({ length: quantity }, (_, offset) => ({
          userId,
          projectId: owned.id,
          status: "queued" as const,
          position: first + offset,
        })),
      )
      .returning({ id: printJob.id });
    return created.map((row) => row.id);
  });
}

export function createIdeaRoutes(db: Database) {
  return new Hono<{ Variables: SessionVariables }>().get("/", async (c) => {
    const rows = await findProjects(db, c.get("userId"), { ideas: true });
    return c.json<Project[]>(rows.map(toProject));
  });
}

export function createProjectRoutes(db: Database, storage: Storage) {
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
        const [row] = await findProjects(db, c.get("userId"), { id: id.data });
        if (!row) {
          return c.body(null, 404);
        }
        return c.json(toProject(row), 200);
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
      .post("/", projectRequest, async (c) => {
        const body = c.req.valid("json");
        const id = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(project)
            .values({
              userId: c.get("userId"),
              title: body.title,
              notes: body.notes,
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
      // Saving replaces title, notes, plates and filaments as a whole, like the form that sends them.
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
        const created = await queueProject(db, userId, id.data, c.req.valid("json").quantity);
        if (!created) {
          return c.body(null, 404);
        }
        return c.json<Job[]>(await findJobs(db, userId, { ids: created }), 201);
      })
  );
}
