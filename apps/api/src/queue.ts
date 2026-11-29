import {
  type Job,
  type ProjectJob,
  queueOrderSchema,
  type ValidationError,
} from "@print-planner/contracts";
import { reassignPositions } from "@print-planner/core";
import { and, type Database, eq, inArray, max, printJob, user } from "@print-planner/db";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { projectDetails, type Transaction, toProject } from "./project-rows.ts";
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
    note: row.note,
    project: toProject(row.project),
  }));
}

// A waiting or printing job's place counts the user's whole queue from the front, so the gaps that
// removed jobs leave between positions never show. One read keeps places and statuses consistent.
export async function findProjectJobs(
  db: Database,
  userId: string,
  projectId: string,
): Promise<ProjectJob[]> {
  const rows = await db.query.printJob.findMany({
    columns: { id: true, projectId: true, status: true, completedAt: true, note: true },
    where: (row, { and, eq, inArray, or }) =>
      and(
        eq(row.userId, userId),
        or(inArray(row.status, queueStatuses), eq(row.projectId, projectId)),
      ),
    orderBy: (row, { asc }) => [asc(row.position)],
  });
  const open: ProjectJob[] = [];
  const done: (ProjectJob & { completedAt: string })[] = [];
  let place = 0;
  for (const row of rows) {
    if (row.status === "done") {
      if (row.completedAt === null) {
        throw new Error(`Done job ${row.id} has no completion date`);
      }
      if (row.projectId === projectId) {
        const completedAt = row.completedAt.toISOString();
        done.push({ id: row.id, status: row.status, place: null, completedAt, note: row.note });
      }
      continue;
    }
    place += 1;
    if (row.projectId === projectId) {
      open.push({ id: row.id, status: row.status, place, completedAt: null, note: row.note });
    }
  }
  done.sort((first, second) => Date.parse(second.completedAt) - Date.parse(first.completedAt));
  return [...open, ...done];
}

// Queuing appends: the jobs take the positions after the user's highest one, in one block.
export async function appendJobs(
  tx: Transaction,
  userId: string,
  projectId: string,
  quantity: number,
  note: string | null,
): Promise<string[]> {
  // Holding the user's row serialises concurrent queuing, so two requests never share positions.
  await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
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
        projectId,
        status: "queued" as const,
        position: first + offset,
        note,
      })),
    )
    .returning({ id: printJob.id });
  return created.map((row) => row.id);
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
