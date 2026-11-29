import {
  type FilamentInput,
  type PlateInput,
  projectRequestSchema,
  type ThreemfRefusal,
} from "@print-planner/contracts";
import { DOMParser, type Element, onErrorStopParsing } from "@xmldom/xmldom";
import { unzipSync } from "fflate";

export type ThreemfReading =
  | { kind: "sliced"; plates: PlateInput[]; filaments: FilamentInput[] }
  | { kind: "unsliced" }
  | { kind: "refused"; reason: ThreemfRefusal };

// Every 3MF holds its model at this path, a project file as well as an exported sliced file.
const modelEntry = "3D/3dmodel.model";

// Bambu Studio writes per-plate times and filament use here, but only into an exported sliced file
// (.gcode.3mf); in a saved project file it holds just a header.
const sliceInfoEntry = "Metadata/slice_info.config";

// Slice data is the only entry unpacked, so it is the only one capped; models and G-code are never
// unpacked. A real file's slice data is a few kilobytes per plate.
export const maxSliceInfoBytes = 8 * 1024 * 1024;

type Archive = { model: boolean; sliceInfo: Uint8Array | undefined; oversized: boolean };

function unpack(bytes: Uint8Array): Archive | undefined {
  let model = false;
  let oversized = false;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      // Unpacking writes into a buffer of the declared size, so a declared size within the cap
      // bounds the memory even when the data claims less than it holds.
      filter: (entry) => {
        if (entry.name === modelEntry) {
          model = true;
        }
        if (entry.name !== sliceInfoEntry) {
          return false;
        }
        oversized = entry.originalSize > maxSliceInfoBytes;
        return !oversized;
      },
    });
  } catch (error) {
    if (isFlateError(error)) {
      return undefined;
    }
    throw error;
  }
  return { model, sliceInfo: entries[sliceInfoEntry], oversized };
}

// fflate reports a damaged or foreign archive with an Error that carries a numeric code.
function isFlateError(error: unknown): boolean {
  return error instanceof Error && "code" in error && typeof error.code === "number";
}

function parseXml(bytes: Uint8Array): Element | undefined {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) {
      return undefined;
    }
    throw error;
  }
  try {
    // xmldom never resolves external entities and leaves entities a DOCTYPE declares unexpanded.
    const document = new DOMParser({ onError: onErrorStopParsing }).parseFromString(
      text,
      "text/xml",
    );
    return document.documentElement ?? undefined;
  } catch (error) {
    if (error instanceof Error && error.name === "ParseError") {
      return undefined;
    }
    throw error;
  }
}

function childElements(parent: Element, tagName: string): Element[] {
  return Array.from(parent.childNodes).filter(
    (node): node is Element => node.nodeType === node.ELEMENT_NODE && node.nodeName === tagName,
  );
}

const decimal = /^[0-9]+(?:\.[0-9]+)?$/;

function decimalOf(value: string | null | undefined): number | undefined {
  return value !== null && value !== undefined && decimal.test(value) ? Number(value) : undefined;
}

function metadataOf(plate: Element, key: string): string | undefined {
  return (
    childElements(plate, "metadata")
      .find((metadata) => metadata.getAttribute("key") === key)
      ?.getAttribute("value") ?? undefined
  );
}

// Two decimals, as Bambu Studio writes grams; sums would otherwise carry floating point noise.
function roundGrams(grams: number): number {
  return Math.round(grams * 100) / 100;
}

type SliceData = { plates: PlateInput[]; filaments: FilamentInput[] };

// Each plate names the filaments it uses by their slot; the project's filaments are the slots in
// order, with their grams summed over all plates.
function sliceDataOf(plates: Element[]): SliceData | undefined {
  const plateRows: PlateInput[] = [];
  const slots = new Map<number, FilamentInput>();
  for (const plate of plates) {
    const seconds = decimalOf(metadataOf(plate, "prediction"));
    const grams = decimalOf(metadataOf(plate, "weight"));
    if (seconds === undefined || grams === undefined) {
      return undefined;
    }
    plateRows.push({ estimatedMinutes: Math.round(seconds / 60), filamentGrams: grams });
    for (const filament of childElements(plate, "filament")) {
      const slot = decimalOf(filament.getAttribute("id"));
      const used = decimalOf(filament.getAttribute("used_g"));
      const type = filament.getAttribute("type");
      const color = filament.getAttribute("color");
      if (slot === undefined || used === undefined || type === null || color === null) {
        return undefined;
      }
      const known = slots.get(slot);
      slots.set(slot, { type, color, grams: roundGrams((known?.grams ?? 0) + used) });
    }
  }
  const filaments = [...slots.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([, filament]) => filament);
  // The same limits as plates and filaments entered by hand.
  const checked = projectRequestSchema
    .pick({ plates: true, filaments: true })
    .safeParse({ plates: plateRows, filaments });
  return checked.success ? checked.data : undefined;
}

export function readThreemf(bytes: Uint8Array): ThreemfReading {
  const archive = unpack(bytes);
  if (archive === undefined || !archive.model) {
    return { kind: "refused", reason: "not_threemf" };
  }
  if (archive.oversized) {
    return { kind: "refused", reason: "slice_data_too_large" };
  }
  if (archive.sliceInfo === undefined) {
    return { kind: "unsliced" };
  }
  const config = parseXml(archive.sliceInfo);
  if (config === undefined || config.nodeName !== "config") {
    return { kind: "refused", reason: "unreadable_slice_data" };
  }
  const plates = childElements(config, "plate");
  if (plates.length === 0) {
    return { kind: "unsliced" };
  }
  const sliceData = sliceDataOf(plates);
  if (sliceData === undefined) {
    return { kind: "refused", reason: "unreadable_slice_data" };
  }
  return { kind: "sliced", ...sliceData };
}
