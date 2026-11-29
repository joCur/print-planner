import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Small 3MF files made for the tests: a cube of our own and made-up times, grams and colours, in
// the layout Bambu Studio 2.9 writes. A real export is never committed. Each file stands for a case
// the parser has to handle.
export const sampleFiles = {
  // An exported sliced file of one plate in one colour.
  slicedSinglePlate: "sliced-single-plate.gcode.3mf",
  // An exported sliced file of three plates and three filaments; the first plate uses two of them
  // and the last uses the first filament again.
  slicedMultiPlate: "sliced-multi-plate.gcode.3mf",
  // A saved project file, as MakerWorld hands them out: its slice data holds just a header.
  unslicedProject: "unsliced-project.3mf",
  // A plate in the slice data has no time.
  unreadableSliceData: "unreadable-slice-data.3mf",
  // Slice data that unpacks to more than the cap, padded with spaces.
  oversizedSliceData: "oversized-slice-info.3mf",
  // A ZIP archive without a 3D model.
  plainArchive: "plain-archive.zip",
} as const;

export type SampleFile = keyof typeof sampleFiles;

export function sampleFilePath(sample: SampleFile): string {
  return fileURLToPath(new URL(sampleFiles[sample], import.meta.url));
}

export function sampleFile(sample: SampleFile): Uint8Array<ArrayBuffer> {
  return new Uint8Array(readFileSync(sampleFilePath(sample)));
}
