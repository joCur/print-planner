import {
  type Collection,
  type CollectionError,
  collectionProjectsRequestSchema,
  collectionRequestSchema,
  type ValidationError,
} from "@print-planner/contracts";
import {
  and,
  collection,
  collectionProject,
  type Database,
  eq,
  inArray,
  ne,
  project,
  sql,
  user,
} from "@print-planner/db";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";
import type { Transaction } from "./project-rows.ts";
import type { SessionVariables } from "./session.ts";

const collectionId = z.uuid();
const projectId = z.uuid();

const collectionRequest = validator("json", (value, c) => {
  const parsed = collectionRequestSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

const projectsRequest = validator("json", (value, c) => {
  const parsed = collectionProjectsRequestSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

const nameTaken = { error: "name_taken" } as const satisfies CollectionError;

// Holding the user's row serialises naming, so two requests cannot both take a free name; the
// unique index on the lower-case name would refuse the second one with an error instead.
async function isNameTaken(
  tx: Transaction,
  userId: string,
  name: string,
  renamedId?: string,
): Promise<boolean> {
  await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
  const [taken] = await tx
    .select({ id: collection.id })
    .from(collection)
    .where(
      and(
        eq(collection.userId, userId),
        sql`lower(${collection.name}) = lower(${name})`,
        renamedId === undefined ? undefined : ne(collection.id, renamedId),
      ),
    );
  return taken !== undefined;
}

type Naming =
  | { outcome: "named"; collection: Collection }
  | { outcome: "taken" }
  | { outcome: "not_found" };

export function createCollectionRoutes(db: Database) {
  return (
    new Hono<{ Variables: SessionVariables }>()
      .get("/", async (c) => {
        const rows = await db
          .select({ id: collection.id, name: collection.name })
          .from(collection)
          .where(eq(collection.userId, c.get("userId")))
          .orderBy(collection.createdAt);
        return c.json<Collection[]>(rows);
      })
      .post("/", collectionRequest, async (c) => {
        const { name } = c.req.valid("json");
        const userId = c.get("userId");
        const created = await db.transaction(async (tx): Promise<Naming> => {
          if (await isNameTaken(tx, userId, name)) {
            return { outcome: "taken" };
          }
          const [row] = await tx
            .insert(collection)
            .values({ userId, name })
            .returning({ id: collection.id, name: collection.name });
          if (!row) {
            throw new Error("Inserting the collection returned no row");
          }
          return { outcome: "named", collection: row };
        });
        if (created.outcome !== "named") {
          return c.json(nameTaken, 409);
        }
        return c.json<Collection, 201>(created.collection, 201);
      })
      .put("/:id", collectionRequest, async (c) => {
        const id = collectionId.safeParse(c.req.param("id"));
        if (!id.success) {
          return c.body(null, 404);
        }
        const { name } = c.req.valid("json");
        const userId = c.get("userId");
        const renamed = await db.transaction(async (tx): Promise<Naming> => {
          if (await isNameTaken(tx, userId, name, id.data)) {
            return { outcome: "taken" };
          }
          const [row] = await tx
            .update(collection)
            .set({ name, updatedAt: new Date() })
            .where(and(eq(collection.id, id.data), eq(collection.userId, userId)))
            .returning({ id: collection.id, name: collection.name });
          return row ? { outcome: "named", collection: row } : { outcome: "not_found" };
        });
        if (renamed.outcome === "not_found") {
          return c.body(null, 404);
        }
        if (renamed.outcome === "taken") {
          return c.json(nameTaken, 409);
        }
        return c.json<Collection, 200>(renamed.collection, 200);
      })
      // The collection's projects stay; they are no longer in any collection.
      .delete("/:id", async (c) => {
        const id = collectionId.safeParse(c.req.param("id"));
        if (!id.success) {
          return c.body(null, 404);
        }
        const deleted = await db
          .delete(collection)
          .where(and(eq(collection.id, id.data), eq(collection.userId, c.get("userId"))))
          .returning({ id: collection.id });
        if (deleted.length === 0) {
          return c.body(null, 404);
        }
        return c.body(null, 204);
      })
      // Moves every listed project into the collection, out of the one it was in. Nothing moves
      // unless the collection and every project belong to the user.
      .post("/:id/projects", projectsRequest, async (c) => {
        const id = collectionId.safeParse(c.req.param("id"));
        if (!id.success) {
          return c.body(null, 404);
        }
        const userId = c.get("userId");
        const projectIds = [...new Set(c.req.valid("json").projectIds)];
        const moved = await db.transaction(async (tx) => {
          const [owned] = await tx
            .select({ id: collection.id })
            .from(collection)
            .where(and(eq(collection.id, id.data), eq(collection.userId, userId)));
          const projects = await tx
            .select({ id: project.id })
            .from(project)
            .where(and(inArray(project.id, projectIds), eq(project.userId, userId)));
          if (!owned || projects.length !== projectIds.length) {
            return false;
          }
          await tx
            .delete(collectionProject)
            .where(inArray(collectionProject.projectId, projectIds));
          await tx
            .insert(collectionProject)
            .values(projectIds.map((movedId) => ({ collectionId: owned.id, projectId: movedId })));
          return true;
        });
        if (!moved) {
          return c.body(null, 404);
        }
        return c.body(null, 204);
      })
      .delete("/:id/projects/:projectId", async (c) => {
        const id = collectionId.safeParse(c.req.param("id"));
        const removedId = projectId.safeParse(c.req.param("projectId"));
        if (!id.success || !removedId.success) {
          return c.body(null, 404);
        }
        const removed = await db
          .delete(collectionProject)
          .where(
            and(
              eq(collectionProject.collectionId, id.data),
              eq(collectionProject.projectId, removedId.data),
              inArray(
                collectionProject.collectionId,
                db
                  .select({ id: collection.id })
                  .from(collection)
                  .where(eq(collection.userId, c.get("userId"))),
              ),
            ),
          )
          .returning({ projectId: collectionProject.projectId });
        if (removed.length === 0) {
          return c.body(null, 404);
        }
        return c.body(null, 204);
      })
  );
}
