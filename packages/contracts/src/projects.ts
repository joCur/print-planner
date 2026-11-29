import { z } from "zod";

export const projectSources = ["makerworld", "manual"] as const;
export const estimateOrigins = ["makerworld", "threemf", "manual"] as const;

export const titleMaxLength = 200;
export const notesMaxLength = 5000;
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

export const createProjectRequestSchema = z.object({
  title: z.string().trim().min(1).max(titleMaxLength),
  // An empty notes field means the project has no notes.
  notes: z
    .string()
    .trim()
    .max(notesMaxLength)
    .transform((notes) => (notes === "" ? null : notes))
    .nullable()
    .default(null),
  plates: z.array(plateInputSchema).max(100).default([]),
  filaments: z.array(filamentInputSchema).max(32).default([]),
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
  createdAt: z.iso.datetime(),
});

export type CreateProjectRequest = z.infer<typeof createProjectRequestSchema>;
export type Project = z.infer<typeof projectSchema>;
export interface ValidationError {
  error: "validation_failed";
}
