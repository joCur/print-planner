import {
  createProjectRequestSchema,
  type Project,
  type ValidationError,
} from "@print-planner/contracts";
import { type Database, filament, plate, project } from "@print-planner/db";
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

export function createProjectRoutes(db: Database) {
  return new Hono<{ Variables: SessionVariables }>()
    .get("/", async (c) => {
      const rows = await findProjects(db, c.get("userId"));
      return c.json<Project[]>(rows.map(toProject));
    })
    .get("/:id", async (c) => {
      const id = projectId.safeParse(c.req.param("id"));
      if (!id.success) {
        return c.notFound();
      }
      const [row] = await findProjects(db, c.get("userId"), id.data);
      if (!row) {
        return c.notFound();
      }
      return c.json<Project>(toProject(row));
    })
    .post(
      "/",
      validator("json", (value, c) => {
        const parsed = createProjectRequestSchema.safeParse(value);
        if (!parsed.success) {
          return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
        }
        return parsed.data;
      }),
      async (c) => {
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
          if (body.plates.length > 0) {
            await tx
              .insert(plate)
              .values(
                body.plates.map((row, position) => ({ ...row, projectId: created.id, position })),
              );
          }
          if (body.filaments.length > 0) {
            await tx.insert(filament).values(
              body.filaments.map((row, position) => ({
                ...row,
                projectId: created.id,
                position,
              })),
            );
          }
          return created.id;
        });
        const [row] = await findProjects(db, c.get("userId"), id);
        if (!row) {
          throw new Error(`Project ${id} vanished right after it was created`);
        }
        return c.json(toProject(row), 201);
      },
    );
}
