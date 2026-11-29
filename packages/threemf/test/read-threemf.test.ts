import { describe, expect, it } from "vitest";
import { type SampleFile, sampleFile } from "../fixtures/index.ts";
import { readThreemf, type ThreemfReading } from "../src/read-threemf.ts";

type Expected =
  | {
      // Plates as [minutes, grams], filaments as [type, colour, grams].
      plates: [number, number][];
      filaments: [string, string, number][];
    }
  | Exclude<ThreemfReading, { kind: "sliced" }>;

function sliced({
  plates,
  filaments,
}: {
  plates: [number, number][];
  filaments: [string, string, number][];
}): ThreemfReading {
  return {
    kind: "sliced",
    plates: plates.map(([estimatedMinutes, filamentGrams]) => ({
      estimatedMinutes,
      filamentGrams,
    })),
    filaments: filaments.map(([type, color, grams]) => ({ type, color, grams })),
  };
}

// Expected values are read off the sample files by hand: plate time in seconds rounded to whole
// minutes, plate weight in grams, and each filament's grams summed over the plates that use it.
const cases: [SampleFile, Expected][] = [
  ["slicedSinglePlate", { plates: [[47, 14.27]], filaments: [["PLA", "#F2F2F2", 14.27]] }],
  [
    "slicedMultiPlate",
    {
      plates: [
        [91, 31.5],
        [45, 12.4],
        [1, 0.8],
      ],
      filaments: [
        ["PLA", "#F2F2F2", 21.05],
        ["PLA", "#1E1E1E", 11.25],
        ["PETG", "#D93B30", 12.4],
      ],
    },
  ],
  ["unslicedProject", { kind: "unsliced" }],
  ["unreadableSliceData", { kind: "refused", reason: "unreadable_slice_data" }],
  ["oversizedSliceData", { kind: "refused", reason: "slice_data_too_large" }],
  ["plainArchive", { kind: "refused", reason: "not_threemf" }],
];

describe("reading a 3MF", () => {
  it.each(cases)("yields what the sample file %s holds", (sample, expected) => {
    expect(readThreemf(sampleFile(sample))).toEqual(
      "kind" in expected ? expected : sliced(expected),
    );
  });

  it("refuses a file that is not a ZIP archive", () => {
    const stl = new TextEncoder().encode("solid cube\nendsolid cube\n");

    expect(readThreemf(stl)).toEqual({ kind: "refused", reason: "not_threemf" });
  });
});
