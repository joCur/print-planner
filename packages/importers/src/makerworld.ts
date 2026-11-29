import type { ImportedModel, ImportedProfile } from "@print-planner/contracts";
import { z } from "zod";
import { parseMakerWorldUrl } from "./makerworld-url.ts";
import { type CoverImage, type ModelSource, ModelSourceError } from "./model-source.ts";

// Only the fields the mapping reads. Everything else in the response is ignored, so additions
// on MakerWorld's side do not break the import, while a renamed or retyped field does.
const plateSchema = z.object({
  index: z.number().int(),
  // Estimated print time in seconds.
  prediction: z.number().nonnegative(),
  // Filament for the plate in grams.
  weight: z.number().nonnegative(),
});

const instanceSchema = z.object({
  id: z.number().int().positive(),
  title: z.string(),
  instanceFilaments: z.array(
    z.object({
      type: z.string().min(1),
      color: z.string().regex(/^#[0-9a-f]{6}$/i),
      // Grams as a decimal string, for example "14".
      usedG: z.string().regex(/^[0-9]+(?:\.[0-9]+)?$/),
    }),
  ),
  extention: z.object({
    modelInfo: z.object({
      compatibility: z.object({ devProductName: z.string() }),
      plates: z.array(plateSchema),
    }),
  }),
});

const designSchema = z.object({
  id: z.number().int().nonnegative(),
  title: z.string(),
  coverUrl: z.string(),
  designCreator: z.object({ name: z.string() }),
  // Models published without print profiles answer with null.
  instances: z.array(instanceSchema).nullable(),
});

type Instance = z.infer<typeof instanceSchema>;

function toProfile(instance: Instance): ImportedProfile {
  const { modelInfo } = instance.extention;
  const plates = modelInfo.plates
    .toSorted((a, b) => a.index - b.index)
    .map((plate) => ({
      estimatedMinutes: Math.round(plate.prediction / 60),
      filamentGrams: plate.weight,
    }));
  return {
    id: String(instance.id),
    title: instance.title,
    printer: modelInfo.compatibility.devProductName,
    plates,
    filaments: instance.instanceFilaments.map((filament) => ({
      type: filament.type,
      color: filament.color,
      grams: Number(filament.usedG),
    })),
    totalMinutes: plates.reduce((sum, plate) => sum + plate.estimatedMinutes, 0),
  };
}

// Maps a recorded or live design response. Returns undefined for the empty design MakerWorld
// answers with, status 200 and id 0, when a model id does not exist or is not public.
export function mapMakerWorldDesign(response: unknown): ImportedModel | undefined {
  const parsed = designSchema.safeParse(response);
  if (!parsed.success) {
    throw new ModelSourceError("MakerWorld design response does not match the expected shape", {
      cause: parsed.error,
    });
  }
  const design = parsed.data;
  if (design.id === 0) {
    return undefined;
  }
  return {
    modelId: String(design.id),
    title: design.title,
    author: design.designCreator.name,
    coverUrl: design.coverUrl,
    profiles: (design.instances ?? []).map(toProfile),
  };
}

const coverMaxBytes = 10 * 1024 * 1024;

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

// MakerWorld's image host labels covers application/octet-stream, so the type is read from the
// file itself. Anything that is not one of these formats is refused.
function imageType(bytes: Uint8Array): string | undefined {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return "image/jpeg";
  }
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return "image/webp";
  }
  return undefined;
}

export interface MakerWorldOptions {
  // Origin of the design API. Production uses the fixed public host; tests point it elsewhere.
  apiUrl: string;
  // Origin cover images must come from. A cover URL on any other origin is never fetched.
  imageUrl: string;
  fetch: typeof globalThis.fetch;
}

// A MakerWorld that stops answering must not hold an import open, so the limit covers reading
// the body as well as waiting for the response.
const requestTimeoutMs = 10_000;

async function request<T>(
  fetch: typeof globalThis.fetch,
  url: URL,
  accept: string,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  const target = `${url.origin}${url.pathname}`;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(
      new ModelSourceError(`Requesting ${target} took longer than ${requestTimeoutMs} ms`),
    );
  }, requestTimeoutMs);
  try {
    const response = await fetch(url, {
      headers: { accept },
      redirect: "error",
      signal: controller.signal,
    });
    return await read(response);
  } catch (error) {
    if (error instanceof ModelSourceError) {
      throw error;
    }
    throw new ModelSourceError(`Requesting ${target} failed`, { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

export function createMakerWorldSource({
  apiUrl,
  imageUrl,
  fetch,
}: MakerWorldOptions): ModelSource {
  const imageOrigin = new URL(imageUrl).origin;

  return {
    parseUrl: parseMakerWorldUrl,

    async fetchModel(modelId) {
      const url = new URL(`/v1/design-service/design/${encodeURIComponent(modelId)}`, apiUrl);
      return request(fetch, url, "application/json", async (response) => {
        if (response.status === 404) {
          return undefined;
        }
        if (!response.ok) {
          throw new ModelSourceError(`MakerWorld answered ${response.status} for model ${modelId}`);
        }
        let body: unknown;
        try {
          body = await response.json();
        } catch (error) {
          throw new ModelSourceError(`MakerWorld sent no JSON for model ${modelId}`, {
            cause: error,
          });
        }
        const model = mapMakerWorldDesign(body);
        if (model !== undefined && model.modelId !== modelId) {
          throw new ModelSourceError(`MakerWorld answered model ${model.modelId} for ${modelId}`);
        }
        return model;
      });
    },

    async fetchCover(model): Promise<CoverImage> {
      const url = new URL(model.coverUrl);
      if (url.origin !== imageOrigin) {
        throw new ModelSourceError(`Cover of model ${model.modelId} is not on ${imageOrigin}`);
      }
      const bytes = await request(fetch, url, "image/*", async (response) => {
        if (!response.ok) {
          throw new ModelSourceError(`Cover of model ${model.modelId} answered ${response.status}`);
        }
        return new Uint8Array(await response.arrayBuffer());
      });
      if (bytes.byteLength > coverMaxBytes) {
        throw new ModelSourceError(
          `Cover of model ${model.modelId} has ${bytes.byteLength} bytes, more than ${coverMaxBytes}`,
        );
      }
      const mediaType = imageType(bytes);
      if (mediaType === undefined) {
        throw new ModelSourceError(`Cover of model ${model.modelId} is not a JPEG, PNG or WebP`);
      }
      const name = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf("/") + 1));
      if (name === "") {
        throw new ModelSourceError(`Cover URL of model ${model.modelId} names no file`);
      }
      return { bytes, mediaType, name };
    },
  };
}
