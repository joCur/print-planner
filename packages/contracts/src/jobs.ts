import { z } from "zod";
import { projectSchema } from "./projects.ts";

export const jobStatuses = ["queued", "in_progress", "done"] as const;

// The quantity sheet offers 1 to 20; more copies in one go are far more likely a typo than a plan.
export const maxQueueQuantity = 20;

// A short reminder of what one print is for, such as who it is a gift for. An empty note means the
// job has none.
export const jobNoteMaxLength = 200;

const jobNote = z
  .string()
  .trim()
  .max(jobNoteMaxLength)
  .transform((note) => (note === "" ? null : note))
  .nullable();

export const queueRequestSchema = z.object({
  quantity: z.number().int().min(1).max(maxQueueQuantity),
  // Every job queued in one go gets the same note.
  note: jobNote.default(null),
});

export const jobNoteChangeSchema = z.object({
  note: jobNote,
});

export const jobSchema = z.object({
  id: z.uuid(),
  status: z.enum(jobStatuses),
  // Set when the job is marked done, empty while it is still waiting or printing.
  completedAt: z.iso.datetime().nullable(),
  note: z.string().nullable(),
  project: projectSchema,
});

// A job as its project's page lists it.
export const projectJobSchema = z.object({
  id: z.uuid(),
  status: z.enum(jobStatuses),
  // The job's place in the queue, counted from 1, while it waits or prints; a done job has none.
  place: z.number().int().positive().nullable(),
  completedAt: z.iso.datetime().nullable(),
  note: z.string().nullable(),
});

// Waiting and printing jobs come in queue order, then done ones newest first.
export const projectDetailSchema = projectSchema.extend({
  jobs: z.array(projectJobSchema),
});

// Going back to queued is for a done job whose print failed, or a started job that was not
// started after all.
export const jobStatusChangeSchema = z.object({
  status: z.enum(jobStatuses),
});

// The whole queue in its new order: every waiting or printing job of the user, each exactly once.
export const queueOrderSchema = z.object({
  jobIds: z.array(z.uuid()),
});

export type QueueRequest = z.infer<typeof queueRequestSchema>;
export type Job = z.infer<typeof jobSchema>;
export type QueueOrder = z.infer<typeof queueOrderSchema>;
export type JobStatusChange = z.infer<typeof jobStatusChangeSchema>;
export type ProjectJob = z.infer<typeof projectJobSchema>;
export type ProjectDetail = z.infer<typeof projectDetailSchema>;
