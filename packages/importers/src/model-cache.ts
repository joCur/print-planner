import type { ImportedModel } from "@print-planner/contracts";
import type { CoverImage, ModelSource } from "./model-source.ts";

const maxAgeMs = 60 * 60 * 1000;
const maxModels = 200;
// Covers are far larger than model data, so fewer of them are kept.
const maxCovers = 20;

interface Entry<T> {
  value: T;
  fetchedAt: number;
}

function createStore<T>(maxEntries: number, now: () => number) {
  const entries = new Map<string, Entry<T>>();
  return {
    get(key: string): T | undefined {
      const entry = entries.get(key);
      if (entry === undefined) {
        return undefined;
      }
      if (now() - entry.fetchedAt >= maxAgeMs) {
        entries.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key: string, value: T) {
      entries.delete(key);
      entries.set(key, { value, fetchedAt: now() });
      // A map keeps insertion order, so the first key is the one fetched longest ago.
      const oldest = entries.keys().next();
      if (entries.size > maxEntries && !oldest.done) {
        entries.delete(oldest.value);
      }
    },
  };
}

// Previewing a model and then importing it asks the source twice within moments; the cache keeps
// that, and any import of the same model within the hour, to one request. It is shared by all
// users because model data is public.
// Only models that exist are kept: a missing model or a failed request is asked for again.
export function withModelCache(source: ModelSource, now: () => number): ModelSource {
  const models = createStore<ImportedModel>(maxModels, now);
  const covers = createStore<CoverImage>(maxCovers, now);

  return {
    parseUrl: (url) => source.parseUrl(url),

    async fetchModel(modelId) {
      const cached = models.get(modelId);
      if (cached !== undefined) {
        return cached;
      }
      const model = await source.fetchModel(modelId);
      if (model !== undefined) {
        models.set(modelId, model);
      }
      return model;
    },

    async fetchCover(model) {
      const cached = covers.get(model.coverUrl);
      if (cached !== undefined) {
        return cached;
      }
      const cover = await source.fetchCover(model);
      covers.set(model.coverUrl, cover);
      return cover;
    },
  };
}
