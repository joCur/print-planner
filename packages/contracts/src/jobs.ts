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
  project: projectSchema,
});

export type QueueRequest = z.infer<typeof queueRequestSchema>;
export type Job = z.infer<typeof jobSchema>;
