import type { ImportedModel } from "@print-planner/contracts";

export interface ModelReference {
  modelId: string;
  // The profile the link points at, if it names one.
  profileId: string | null;
}

export interface CoverImage {
  bytes: Uint8Array;
  mediaType: string;
  name: string;
}

// Raised when the source answers in a way the importer cannot use: an error status, an
// unreachable host, or a response whose shape no longer matches what the mapping expects.
export class ModelSourceError extends Error {
  override readonly name = "ModelSourceError";
}

// A place models are imported from. Everything source-specific stays behind this interface.
export interface ModelSource {
  // Returns undefined for anything that is not a model link of this source; such input is never
  // fetched.
  parseUrl(url: string): ModelReference | undefined;
  // Returns undefined when the source has no such model.
  fetchModel(modelId: string): Promise<ImportedModel | undefined>;
  fetchCover(model: ImportedModel): Promise<CoverImage>;
}
