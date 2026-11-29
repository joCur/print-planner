import { describe, expect, it } from "vitest";
import { recordedDesign, recordedModels } from "../fixtures/makerworld/index.ts";
import { mapMakerWorldDesign } from "../src/makerworld.ts";

type Expected = {
  title: string;
  author: string;
  // [id, plates as [minutes, grams], filaments as [type, colour, grams], total minutes]
  profiles: [string, [number, number][], [string, string, number][], number][];
};

// Expected values are read off the recorded responses by hand: plate time in seconds rounded to
// whole minutes, plate and filament weight in grams.
const cases: [keyof typeof recordedModels, Expected][] = [
  [
    "singlePlate",
    {
      title: "Ceiling lamp cable cover and screw",
      author: "Pete",
      profiles: [["977273", [[154, 60]], [["PLA", "#FFFFFF", 60]], 154]],
    },
  ],
  [
    "multiPlate",
    {
      title: "El Grande Board Game Insert",
      author: "Joona Simoska",
      profiles: [
        [
          "977308",
          [
            [229, 200],
            [251, 213],
            [189, 165],
            [232, 195],
            [66, 52],
          ],
          [["PLA", "#00FF00", 825]],
          967,
        ],
      ],
    },
  ],
  [
    "multiColour",
    {
      title: "sweetheart 1",
      author: "c.c.c.",
      profiles: [
        [
          "977254",
          [[81, 18]],
          [
            ["PLA", "#FFFFFF", 14],
            ["PLA", "#353535", 1],
            ["PLA", "#000000", 1],
            ["PLA", "#B70F33", 2],
          ],
          81,
        ],
      ],
    },
  ],
  [
    "severalProfiles",
    {
      title: "I Love Malta Keychain",
      author: "3D by Matthew",
      profiles: [
        [
          "977256",
          [[40, 11]],
          [
            ["PLA", "#FFFFFF", 9],
            ["PLA", "#000000", 1],
            ["PLA", "#131313", 1],
          ],
          40,
        ],
        ["977266", [[32, 8]], [["PLA", "#FFFFFF", 8]], 32],
        ["977394", [[32, 8]], [["PLA", "#FFFFFF", 8]], 32],
      ],
    },
  ],
  [
    "severalPrinters",
    {
      title: "Stormlight archive - The Way of Kings Bookmark",
      author: "FigurenDaniel",
      profiles: [
        [
          "977265",
          [[263, 19]],
          [
            ["PLA", "#F7D959", 5],
            ["PLA", "#0086D6", 14],
          ],
          263,
        ],
        [
          "2979908",
          [
            [186, 17],
            [184, 17],
          ],
          [
            ["PLA", "#FFF144", 20],
            ["PLA", "#0078BF", 7],
            ["PLA", "#057748", 7],
          ],
          370,
        ],
      ],
    },
  ],
  ["withoutProfiles", { title: "SpringBonnie HEAD", author: "EEVEEK", profiles: [] }],
];

describe("mapMakerWorldDesign", () => {
  it.each(cases)("maps the %s fixture", (name, expected) => {
    const modelId = recordedModels[name];
    const model = mapMakerWorldDesign(recordedDesign(modelId));

    expect(model).toMatchObject({
      modelId,
      title: expected.title,
      author: expected.author,
      coverUrl: expect.stringMatching(/^https:\/\/makerworld\.bblmw\.com\//),
    });
    expect(
      model?.profiles.map((profile) => [
        profile.id,
        profile.plates.map((plate) => [plate.estimatedMinutes, plate.filamentGrams]),
        profile.filaments.map((filament) => [filament.type, filament.color, filament.grams]),
        profile.totalMinutes,
      ]),
    ).toEqual(expected.profiles);
  });

  it("lists every printer a profile fits, the one it was sliced for included, sorted by name", () => {
    const model = mapMakerWorldDesign(recordedDesign(recordedModels.severalPrinters));

    // Read off the recorded response: compatibility and otherCompatibility of each profile, in
    // name order. The first profile was sliced for the A1, the second for the P1S.
    expect(model?.profiles.map((profile) => [profile.id, profile.printers])).toEqual([
      [
        "977265",
        [
          "A1",
          "A2L",
          "H2C",
          "H2D",
          "H2D Pro",
          "H2S",
          "H3C",
          "P1P",
          "P1S",
          "P2S",
          "P3C",
          "X1",
          "X1 Carbon",
          "X1E",
          "X2D",
        ],
      ],
      [
        "2979908",
        [
          "A1",
          "A2L",
          "H2C",
          "H2D",
          "H2D Pro",
          "H2S",
          "H3C",
          "P1P",
          "P1S",
          "P2S",
          "P3C",
          "X1",
          "X1 Carbon",
          "X1E",
          "X2D",
        ],
      ],
    ]);
  });

  it("reads the empty design MakerWorld returns for an unknown id as no model", () => {
    expect(mapMakerWorldDesign(recordedDesign(recordedModels.missing))).toBeUndefined();
  });
});
