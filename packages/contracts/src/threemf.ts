import { z } from "zod";
import { projectSchema } from "./projects.ts";

export const threemfMediaType = "model/3mf";

// Why a file was not attached. Only slice data is unpacked, so its size is the one capped.
export const threemfRefusals = [
  "not_threemf",
  "slice_data_too_large",
  "unreadable_slice_data",
] as const;

export type ThreemfRefusal = (typeof threemfRefusals)[number];

export interface ThreemfError {
  error: ThreemfRefusal | "too_large";
}

// A file without slice data is attached all the same; the project then keeps its estimates.
export const threemfAttachmentSchema = z.object({
  project: projectSchema,
  sliced: z.boolean(),
});

export type ThreemfAttachment = z.infer<typeof threemfAttachmentSchema>;
