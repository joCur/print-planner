import { describe, expect, it } from "vitest";
import { compareShapes } from "../src/response-shape.ts";

describe("compareShapes", () => {
  it.each([
    ["equal values", { id: 1, title: "a" }, { id: 1, title: "a" }],
    ["different values of the same kind", { id: 1, title: "a" }, { id: 2, title: "b" }],
    [
      "a different number of array elements",
      { instances: [{ id: 1 }] },
      { instances: [{ id: 1 }, { id: 2 }, { id: 3 }] },
    ],
    ["the same keys in another order", { a: 1, b: "x" }, { b: "y", a: 2 }],
  ])("finds no difference for %s", (_case, recorded, live) => {
    expect(compareShapes(recorded, live)).toEqual([]);
  });

  it.each([
    [
      "a removed field",
      { id: 1, coverUrl: "x" },
      { id: 1 },
      [{ path: "$.coverUrl", change: "removed", recorded: ["string"] }],
    ],
    [
      "an added field",
      { id: 1 },
      { id: 1, rating: 5 },
      [{ path: "$.rating", change: "added", live: ["number"] }],
    ],
    [
      "a field that changed kind",
      { usedG: "14" },
      { usedG: 14 },
      [{ path: "$.usedG", change: "retyped", recorded: ["string"], live: ["number"] }],
    ],
    [
      "a field that became null",
      { instances: [{ id: 1 }] },
      { instances: null },
      [
        { path: "$.instances", change: "retyped", recorded: ["array"], live: ["null"] },
        { path: "$.instances[]", change: "removed", recorded: ["object"] },
      ],
    ],
    [
      "a renamed field inside array elements",
      { instances: [{ extention: { plates: [] } }] },
      { instances: [{ extension: { plates: [] } }] },
      [
        { path: "$.instances[].extension", change: "added", live: ["object"] },
        { path: "$.instances[].extention", change: "removed", recorded: ["object"] },
      ],
    ],
    [
      "an element of mixed kinds in an array",
      { tags: ["a", "b"] },
      { tags: ["a", 2] },
      [{ path: "$.tags[]", change: "retyped", recorded: ["string"], live: ["number", "string"] }],
    ],
  ])("reports %s", (_case, recorded, live, differences) => {
    expect(compareShapes(recorded, live)).toEqual(differences);
  });
});
