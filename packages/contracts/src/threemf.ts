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

export const threemfAttachmentSchema = z.object({
  project: projectSchema,
  // A file with slice data replaced the project's estimates and was not kept. A file without was
  // kept as the project's 3MF, and the estimates stayed as they were.
  sliced: z.boolean(),
});

export type ThreemfAttachment = z.infer<typeof threemfAttachmentSchema>;

// How long a link that hands the file to Bambu Studio works. Bambu Studio fetches the file as soon
// as the link is opened; the page renews its link well before it runs out.
export const threemfLinkLifetimeMinutes = 15;

export const threemfLinkSchema = z.object({
  // Relative to the app's address. It needs no session, so Bambu Studio can fetch it.
  path: z.string(),
});

export type ThreemfLink = z.infer<typeof threemfLinkSchema>;
