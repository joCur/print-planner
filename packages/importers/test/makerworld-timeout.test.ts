import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMakerWorldSource } from "../src/makerworld.ts";
import { ModelSourceError } from "../src/model-source.ts";

// Stands in for a MakerWorld that accepts the connection and then never answers.
const silent: typeof globalThis.fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });

describe("a MakerWorld that does not answer", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("fails the request after 10 seconds, and not before", async () => {
    const source = createMakerWorldSource({
      apiUrl: "https://api.makerworld.test",
      imageUrl: "https://images.makerworld.test",
      fetch: silent,
    });
    let settled = false;
    const fetched = source.fetchModel("1000016").finally(() => {
      settled = true;
    });
    const failure = expect(fetched).rejects.toBeInstanceOf(ModelSourceError);

    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await failure;
  });
});
