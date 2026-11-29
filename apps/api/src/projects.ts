import {
  type Project,
  type ProjectRequest,
  projectRequestSchema,
  type ValidationError,
} from "@print-planner/contracts";
import { and, type Database, eq, filament, plate, project } from "@print-planner/db";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";
import type { SessionVariables } from "./session.ts";

const projectId = z.uuid();

type ProjectRow = Awaited<ReturnType<typeof findProjects>>[number];

// Every read is scoped to one user; passing an id narrows it to that project.
function findProjects(db: Database, userId: string, id?: string) {
  return db.query.project.findMany({
    where: (row, { and, eq }) =>
      id === undefined ? eq(row.userId, userId) : and(eq(row.userId, userId), eq(row.id, id)),
    orderBy: (row, { desc }) => [desc(row.createdAt)],
    with: {
      plates: { orderBy: (row, { asc }) => [asc(row.position)] },
      filaments: { orderBy: (row, { asc }) => [asc(row.position)] },
    },
  });
}

function toProject(row: ProjectRow): Project {
  const plates = row.plates.map(({ estimatedMinutes, filamentGrams }) => ({
    estimatedMinutes,
    filamentGrams,
  }));
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    source: row.source,
    estimateOrigin: row.estimateOrigin,
    plates,
    filaments: row.filaments.map(({ type, color, grams }) => ({ type, color, grams })),
    totalMinutes: plates.reduce((sum, { estimatedMinutes }) => sum + estimatedMinutes, 0),
    createdAt: row.createdAt.toISOString(),
  };
}

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Plates and filaments are stored in the order given; their position is the index in the request.
async function insertPlatesAndFilaments(tx: Transaction, projectId: string, body: ProjectRequest) {
  if (body.plates.length > 0) {
    await tx
      .insert(plate)
      .values(body.plates.map((row, position) => ({ ...row, projectId, position })));
  }
  if (body.filaments.length > 0) {
    await tx
      .insert(filament)
      .values(body.filaments.map((row, position) => ({ ...row, projectId, position })));
  }
}

const projectRequest = validator("json", (value, c) => {
  const parsed = projectRequestSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

export function createProjectRoutes(db: Database) {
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
        const [row] = await findProjects(db, c.get("userId"), id.data);
        if (!row) {
          return c.body(null, 404);
        }
        return c.json(toProject(row), 200);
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
        const [row] = await findProjects(db, c.get("userId"), id);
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
        const [row] = await findProjects(db, userId, id.data);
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
        // Plates and filaments go with the project through their foreign keys.
        const deleted = await db
          .delete(project)
          .where(and(eq(project.id, id.data), eq(project.userId, c.get("userId"))))
          .returning({ id: project.id });
        if (deleted.length === 0) {
          return c.body(null, 404);
        }
        return c.body(null, 204);
      })
  );
}
