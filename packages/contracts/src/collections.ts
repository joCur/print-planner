import { z } from "zod";

export const collectionNameMaxLength = 60;

// Names are compared without regard to letter case, so "Figures" and "figures" are the same name.
export const collectionRequestSchema = z.object({
  name: z.string().trim().min(1).max(collectionNameMaxLength),
});

export const collectionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
});

// Moving puts every listed project into the collection, out of the one it was in before.
export const collectionProjectsRequestSchema = z.object({
  projectIds: z.array(z.uuid()).min(1).max(1000),
});

export type CollectionRequest = z.infer<typeof collectionRequestSchema>;
export type Collection = z.infer<typeof collectionSchema>;
export type CollectionProjectsRequest = z.infer<typeof collectionProjectsRequestSchema>;
export interface CollectionError {
  error: "name_taken";
}
