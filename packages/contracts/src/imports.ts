import { z } from "zod";
import { filamentInputSchema, plateInputSchema } from "./projects.ts";

// Long enough for any real model link with tracking parameters, short enough to refuse junk.
export const importUrlMaxLength = 2000;

const externalId = z.string().regex(/^[1-9][0-9]{0,18}$/);

export const importPreviewRequestSchema = z.object({
  url: z.string().trim().min(1).max(importUrlMaxLength),
});

export const importRequestSchema = importPreviewRequestSchema.extend({
  // Each chosen profile becomes a project of its own.
  profileIds: z
    .array(externalId)
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length, "Each profile can be chosen once"),
  // Projects added to a collection are ideas in it, whatever the import destination says, so
  // they show where the user added them.
  collectionId: z.uuid().nullable().default(null),
});

export const importedProfileSchema = z.object({
  id: externalId,
  title: z.string(),
  // Every printer the source says the profile fits, the one it was sliced for included, sorted by
  // name. Users look for their own printer, so none is singled out.
  printers: z.array(z.string()),
  plates: z.array(plateInputSchema),
  filaments: z.array(filamentInputSchema),
  totalMinutes: z.number().int().nonnegative(),
});

export const importedModelSchema = z.object({
  modelId: externalId,
  title: z.string(),
  author: z.string(),
  coverUrl: z.url(),
  profiles: z.array(importedProfileSchema),
});

// Where a project the user already has stands: never queued, waiting in the queue (position 1
// is next), or printed.
export const existingPlaceSchema = z.discriminatedUnion("view", [
  z.object({ view: z.literal("ideas") }),
  z.object({ view: z.literal("queue"), position: z.number().int().positive() }),
  z.object({ view: z.literal("printed") }),
]);

export const existingProjectSchema = z.object({
  title: z.string(),
  place: existingPlaceSchema,
});

export const importPreviewSchema = importedModelSchema.extend({
  // The profile the submitted link names, when it names one the model has.
  selectedProfileId: externalId.nullable(),
  // The user's latest project from the same model, so a second import is a deliberate choice.
  existing: existingProjectSchema.nullable(),
});

export const importErrors = [
  "invalid_url",
  "model_not_found",
  "profile_not_found",
  "import_failed",
  "rate_limited",
] as const;

export interface ImportError {
  error: (typeof importErrors)[number];
}

export type ImportPreviewRequest = z.infer<typeof importPreviewRequestSchema>;
export type ImportRequest = z.infer<typeof importRequestSchema>;
export type ImportedProfile = z.infer<typeof importedProfileSchema>;
export type ImportedModel = z.infer<typeof importedModelSchema>;
export type ImportPreview = z.infer<typeof importPreviewSchema>;
export type ExistingProject = z.infer<typeof existingProjectSchema>;
