import { z } from "zod";
import { collectionSchema } from "./collections.ts";

export const projectSources = ["makerworld", "manual"] as const;
export const estimateOrigins = ["makerworld", "threemf", "manual"] as const;

export const titleMaxLength = 200;
export const notesMaxLength = 5000;
export const linkMaxLength = 2000;
export const filamentTypeMaxLength = 40;

const grams = z.number().nonnegative().max(100_000);

export const plateInputSchema = z.object({
  estimatedMinutes: z
    .number()
    .int()
    .nonnegative()
    .max(60 * 24 * 30),
  filamentGrams: grams,
});

export const filamentInputSchema = z.object({
  type: z.string().trim().min(1).max(filamentTypeMaxLength),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  grams,
});

export const projectRequestSchema = z.object({
  title: z.string().trim().min(1).max(titleMaxLength),
  // An empty notes field means the project has no notes.
  notes: z
    .string()
    .trim()
    .max(notesMaxLength)
    .transform((notes) => (notes === "" ? null : notes))
    .nullable()
    .default(null),
  // A web page of the model, kept for manual projects; an imported project's link is the
  // MakerWorld page it came from and does not change. An empty field means no link.
  link: z
    .string()
    .trim()
    .max(linkMaxLength)
    .transform((link) => (link === "" ? null : link))
    .pipe(z.url({ protocol: /^https?$/ }).nullable())
    .nullable()
    .default(null),
  plates: z.array(plateInputSchema).max(100).default([]),
  filaments: z.array(filamentInputSchema).max(32).default([]),
  // A calendar day without a time: the queue counts it as due until the day ends where the user is.
  dueDate: z.iso.date().nullable().default(null),
});

// A project added on the add page can go straight into one of the user's collections.
export const projectCreateRequestSchema = projectRequestSchema.extend({
  collectionId: z.uuid().nullable().default(null),
});

export const projectSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  notes: z.string().nullable(),
  source: z.enum(projectSources),
  estimateOrigin: z.enum(estimateOrigins),
  plates: z.array(plateInputSchema),
  filaments: z.array(filamentInputSchema),
  totalMinutes: z.number().int().nonnegative(),
  link: z.string().nullable(),
  dueDate: z.iso.date().nullable(),
  // Where an imported project came from; manual projects have none.
  external: z
    .object({
      modelId: z.string(),
      profileId: z.string(),
    })
    .nullable(),
  // The stored cover image. A new image gets a new id, so its address changes with it and no browser
  // keeps showing an older image from its cache.
  coverId: z.uuid().nullable(),
  // The attached 3MF, by the name and size it was uploaded with.
  threemf: z
    .object({
      name: z.string(),
      size: z.number().int().nonnegative(),
    })
    .nullable(),
  // The collection the project is kept in. Queued and printed projects keep theirs, so a project
  // that becomes an idea again is back in it.
  collection: collectionSchema.nullable(),
  createdAt: z.iso.datetime(),
});

export type PlateInput = z.infer<typeof plateInputSchema>;
export type FilamentInput = z.infer<typeof filamentInputSchema>;
export type ProjectRequest = z.infer<typeof projectRequestSchema>;
export type ProjectCreateRequest = z.infer<typeof projectCreateRequestSchema>;
export type Project = z.infer<typeof projectSchema>;
export interface ValidationError {
  error: "validation_failed";
}
