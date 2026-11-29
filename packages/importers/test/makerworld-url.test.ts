import { describe, expect, it } from "vitest";
import { parseMakerWorldUrl } from "../src/makerworld-url.ts";

describe("parseMakerWorldUrl", () => {
  it.each([
    ["https://makerworld.com/en/models/1000016-stormlight-archive-bookmark", "1000016", null],
    ["https://makerworld.com/models/1000016", "1000016", null],
    ["https://www.makerworld.com/de/models/1000016-bookmark/", "1000016", null],
    ["https://makerworld.com/zh-cn/models/1000016-bookmark?from=search", "1000016", null],
    ["  https://makerworld.com/en/models/1000016-bookmark  ", "1000016", null],
    ["https://makerworld.com/en/models/1000016-bookmark#profileId-2979908", "1000016", "2979908"],
    ["https://makerworld.com/en/models/1000016?from=search#profileId-977265", "1000016", "977265"],
    ["https://makerworld.com/en/models/1000016-bookmark#comments", "1000016", null],
  ])("reads %s as model %s with profile %s", (url, modelId, profileId) => {
    expect(parseMakerWorldUrl(url)).toEqual({ modelId, profileId });
  });

  it.each([
    "makerworld.com/en/models/1000016",
    "ftp://makerworld.com/en/models/1000016",
    "https://makerworld.com.evil.example/en/models/1000016",
    "https://evil.example/makerworld.com/en/models/1000016",
    "https://user@makerworld.com/en/models/1000016",
    "https://makerworld.com:8443/en/models/1000016",
    "https://makerworld.com/en/collections/1000016",
    "https://makerworld.com/en/models/abc-bookmark",
    "https://makerworld.com/en/models/0",
    "https://makerworld.com/en/models/1000016/comments",
    "https://makerworld.com/en/@maker/models/1000016",
    "",
  ])("refuses %s", (url) => {
    expect(parseMakerWorldUrl(url)).toBeUndefined();
  });
});
