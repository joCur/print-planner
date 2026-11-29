import { type Job, queueOrderSchema, type ValidationError } from "@print-planner/contracts";
import { reassignPositions } from "@print-planner/core";
import { and, type Database, eq, inArray, printJob, user } from "@print-planner/db";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { projectDetails, toProject } from "./project-rows.ts";
import type { SessionVariables } from "./session.ts";

export const queueStatuses = ["queued", "in_progress"] as const;

// Without a filter these are the jobs still waiting or printing, in queue order. Printed jobs
// come newest first.
export async function findJobs(
  db: Database,
  userId: string,
  filter: { ids?: string[]; printed?: true } = {},
): Promise<Job[]> {
  const rows = await db.query.printJob.findMany({
    where: and(
      eq(printJob.userId, userId),
      filter.ids !== undefined
        ? inArray(printJob.id, filter.ids)
        : filter.printed
          ? eq(printJob.status, "done")
          : inArray(printJob.status, queueStatuses),
    ),
    orderBy: (row, { asc, desc }) =>
      filter.printed ? [desc(row.completedAt)] : [asc(row.position)],
    with: { project: { with: projectDetails } },
  });
  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    completedAt: row.completedAt?.toISOString() ?? null,
    project: toProject(row.project),
  }));
}

const queueOrder = validator("json", (value, c) => {
  const parsed = queueOrderSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

async function reorderQueue(db: Database, userId: string, order: string[]): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Holding the user's row keeps queuing and other reorders from changing the queue meanwhile.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    const current = await tx
      .select({ id: printJob.id, position: printJob.position })
      .from(printJob)
      .where(and(eq(printJob.userId, userId), inArray(printJob.status, queueStatuses)));
    const assigned = reassignPositions(current, order);
    if (!assigned) {
      return false;
    }
    for (const { id, position } of assigned) {
      await tx
        .update(printJob)
        .set({ position })
        .where(and(eq(printJob.id, id), eq(printJob.userId, userId)));
    }
    return true;
  });
}

export function createQueueRoutes(db: Database) {
  return (
    new Hono<{ Variables: SessionVariables }>()
      .get("/", async (c) => c.json<Job[]>(await findJobs(db, c.get("userId"))))
      // A list that is not the current queue, for example a stale one or one naming another user's
      // job, changes nothing.
      .put("/", queueOrder, async (c) => {
        const userId = c.get("userId");
        if (!(await reorderQueue(db, userId, c.req.valid("json").jobIds))) {
          return c.body(null, 409);
        }
        return c.json<Job[]>(await findJobs(db, userId), 200);
      })
  );
}
