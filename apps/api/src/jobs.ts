import {
  type Job,
  type JobStatusChange,
  jobStatusChangeSchema,
  type ValidationError,
} from "@print-planner/contracts";
import { and, type Database, eq, inArray, printJob } from "@print-planner/db";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";
import { findJobs } from "./queue.ts";
import type { SessionVariables } from "./session.ts";

const jobId = z.uuid();

// A job is started from the queue and can be finished whether or not it was started first.
const allowedFrom = {
  in_progress: ["queued"],
  done: ["queued", "in_progress"],
} as const satisfies Record<JobStatusChange["status"], readonly Job["status"][]>;

const statusChange = validator("json", (value, c) => {
  const parsed = jobStatusChangeSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

// Neither step touches the position, so a started job keeps its place and a done one leaves the
// queue only because the queue lists waiting and printing jobs.
async function changeStatus(
  db: Database,
  userId: string,
  id: string,
  status: JobStatusChange["status"],
): Promise<"changed" | "not_found" | "conflict"> {
  const changed = await db
    .update(printJob)
    .set({ status, completedAt: status === "done" ? new Date() : null })
    .where(
      and(
        eq(printJob.id, id),
        eq(printJob.userId, userId),
        inArray(printJob.status, allowedFrom[status]),
      ),
    )
    .returning({ id: printJob.id });
  if (changed.length > 0) {
    return "changed";
  }
  const [existing] = await db
    .select({ id: printJob.id })
    .from(printJob)
    .where(and(eq(printJob.id, id), eq(printJob.userId, userId)));
  return existing ? "conflict" : "not_found";
}

export function createJobRoutes(db: Database) {
  return new Hono<{ Variables: SessionVariables }>().patch("/:id", statusChange, async (c) => {
    const id = jobId.safeParse(c.req.param("id"));
    if (!id.success) {
      return c.body(null, 404);
    }
    const userId = c.get("userId");
    const result = await changeStatus(db, userId, id.data, c.req.valid("json").status);
    if (result === "not_found") {
      return c.body(null, 404);
    }
    if (result === "conflict") {
      return c.body(null, 409);
    }
    const [job] = await findJobs(db, userId, { ids: [id.data] });
    if (!job) {
      throw new Error(`Job ${id.data} vanished right after its status changed`);
    }
    return c.json<Job>(job, 200);
  });
}

export function createPrintedRoutes(db: Database) {
  return new Hono<{ Variables: SessionVariables }>().get("/", async (c) =>
    c.json<Job[]>(await findJobs(db, c.get("userId"), { printed: true })),
  );
}
