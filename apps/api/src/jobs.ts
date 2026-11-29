import {
  type Job,
  type JobStatusChange,
  jobNoteChangeSchema,
  jobStatusChangeSchema,
  type ValidationError,
} from "@print-planner/contracts";
import { and, type Database, eq, inArray, max, printJob, user } from "@print-planner/db";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";
import { findJobs, queueStatuses } from "./queue.ts";
import type { SessionVariables } from "./session.ts";

const jobId = z.uuid();

// A job is started from the queue, can be finished whether or not it was started first, and goes
// back to the queue from Printed or when it was not started after all.
const allowedFrom = {
  queued: ["done", "in_progress"],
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

const noteChange = validator("json", (value, c) => {
  const parsed = jobNoteChangeSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

type Outcome = "changed" | "not_found" | "conflict";

async function outcomeOf(db: Database, userId: string, id: string, changed: boolean) {
  if (changed) {
    return "changed";
  }
  const [existing] = await db
    .select({ id: printJob.id })
    .from(printJob)
    .where(and(eq(printJob.id, id), eq(printJob.userId, userId)));
  return existing ? "conflict" : "not_found";
}

// Starting, finishing and taking back a start leave the position alone, so a started job keeps its
// place and a done one leaves the queue only because the queue lists waiting and printing jobs. A
// job sent back from Printed joins the end of the queue like a newly queued one.
async function changeStatus(
  db: Database,
  userId: string,
  id: string,
  status: JobStatusChange["status"],
): Promise<Outcome> {
  const changed = await db.transaction(async (tx) => {
    // Holding the user's row serialises this with queuing, so two jobs never share a position.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    let position: number | undefined;
    const [current] = await tx
      .select({ status: printJob.status })
      .from(printJob)
      .where(and(eq(printJob.id, id), eq(printJob.userId, userId)));
    if (status === "queued" && current?.status === "done") {
      const [highest] = await tx
        .select({ position: max(printJob.position) })
        .from(printJob)
        .where(eq(printJob.userId, userId));
      position = (highest?.position ?? 0) + 1;
    }
    const rows = await tx
      .update(printJob)
      .set({ status, completedAt: status === "done" ? new Date() : null, position })
      .where(
        and(
          eq(printJob.id, id),
          eq(printJob.userId, userId),
          inArray(printJob.status, allowedFrom[status]),
        ),
      )
      .returning({ id: printJob.id });
    return rows.length > 0;
  });
  return outcomeOf(db, userId, id, changed);
}

// Only a job still in the queue can be removed; Printed is the record of what was printed. The
// other jobs keep their positions, which stay in order with a gap.
async function removeJob(db: Database, userId: string, id: string): Promise<Outcome> {
  const removed = await db
    .delete(printJob)
    .where(
      and(
        eq(printJob.id, id),
        eq(printJob.userId, userId),
        inArray(printJob.status, queueStatuses),
      ),
    )
    .returning({ id: printJob.id });
  return outcomeOf(db, userId, id, removed.length > 0);
}

// A note belongs to the job whatever its state, so changing it does not depend on the status.
async function changeNote(db: Database, userId: string, id: string, note: string | null) {
  const rows = await db
    .update(printJob)
    .set({ note })
    .where(and(eq(printJob.id, id), eq(printJob.userId, userId)))
    .returning({ id: printJob.id });
  return rows.length > 0;
}

export function createJobRoutes(db: Database) {
  return new Hono<{ Variables: SessionVariables }>()
    .patch("/:id", statusChange, async (c) => {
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
    })
    .put("/:id/note", noteChange, async (c) => {
      const id = jobId.safeParse(c.req.param("id"));
      if (!id.success) {
        return c.body(null, 404);
      }
      const userId = c.get("userId");
      if (!(await changeNote(db, userId, id.data, c.req.valid("json").note))) {
        return c.body(null, 404);
      }
      const [job] = await findJobs(db, userId, { ids: [id.data] });
      if (!job) {
        throw new Error(`Job ${id.data} vanished right after its note changed`);
      }
      return c.json<Job>(job, 200);
    })
    .delete("/:id", async (c) => {
      const id = jobId.safeParse(c.req.param("id"));
      if (!id.success) {
        return c.body(null, 404);
      }
      const result = await removeJob(db, c.get("userId"), id.data);
      if (result === "not_found") {
        return c.body(null, 404);
      }
      if (result === "conflict") {
        return c.body(null, 409);
      }
      return c.body(null, 204);
    });
}

export function createPrintedRoutes(db: Database) {
  return new Hono<{ Variables: SessionVariables }>().get("/", async (c) =>
    c.json<Job[]>(await findJobs(db, c.get("userId"), { printed: true })),
  );
}
