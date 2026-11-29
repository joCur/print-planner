import { readFileSync } from "node:fs";

// Design responses recorded from api.bambulab.com, unchanged, one per model id. Each one stands
// for a case the mapping has to handle.
export const recordedModels = {
  singlePlate: "1000020",
  multiPlate: "1000049",
  multiColour: "1000008",
  severalProfiles: "1000010",
  severalPrinters: "1000016",
  withoutProfiles: "1000012",
  // MakerWorld answers 200 with an empty design, id 0, for ids that do not exist or are private.
  missing: "1000006",
} as const;

export function recordedDesign(modelId: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`./design-${modelId}.json`, import.meta.url), "utf8"),
  ) as unknown;
}

export function isRecorded(modelId: string): boolean {
  return Object.values(recordedModels).some((id) => id === modelId);
}

// A small PNG served in place of every cover, so no test needs a real model image.
export const recordedCover = new Uint8Array(readFileSync(new URL("./cover.png", import.meta.url)));
