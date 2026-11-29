import { z } from "zod";
import { projectSchema } from "./projects.ts";

export const jobStatuses = ["queued", "in_progress", "done"] as const;

// The quantity sheet offers 1 to 20; more copies in one go are far more likely a typo than a plan.
export const maxQueueQuantity = 20;

export const queueRequestSchema = z.object({
  quantity: z.number().int().min(1).max(maxQueueQuantity),
});

export const jobSchema = z.object({
  id: z.uuid(),
  status: z.enum(jobStatuses),
  // Set when the job is marked done, empty while it is still waiting or printing.
  completedAt: z.iso.datetime().nullable(),
  project: projectSchema,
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
