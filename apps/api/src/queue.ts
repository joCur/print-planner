import type { Job } from "@print-planner/contracts";
import { and, type Database, eq, inArray, printJob } from "@print-planner/db";
import { Hono } from "hono";
import { projectDetails, toProject } from "./project-rows.ts";
import type { SessionVariables } from "./session.ts";

const queueStatuses = ["queued", "in_progress"] as const;

// Jobs come in queue order. Without ids these are the jobs still waiting or printing.
export async function findJobs(
  db: Database,
  userId: string,
  filter: { ids?: string[] } = {},
): Promise<Job[]> {
  const rows = await db.query.printJob.findMany({
    where: and(
      eq(printJob.userId, userId),
      filter.ids === undefined
        ? inArray(printJob.status, queueStatuses)
        : inArray(printJob.id, filter.ids),
    ),
    orderBy: (row, { asc }) => [asc(row.position)],
    with: { project: { with: projectDetails } },
  });
  return rows.map((row) => ({ id: row.id, status: row.status, project: toProject(row.project) }));
}

export function createQueueRoutes(db: Database) {
  return new Hono<{ Variables: SessionVariables }>().get("/", async (c) =>
    c.json<Job[]>(await findJobs(db, c.get("userId"))),
  );
}
