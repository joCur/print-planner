import type { ModelReference } from "./model-source.ts";

const hosts = new Set(["makerworld.com", "www.makerworld.com"]);

// /models/<id>-<slug>, optionally behind a language segment such as /en or /zh-cn.
const modelPath = /^(?:\/[a-z]{2}(?:-[a-z]{2,4})?)?\/models\/([1-9][0-9]{0,18})(?:-[^/]*)?\/?$/i;
const profileHash = /^#profileId-([1-9][0-9]{0,18})$/;

export function parseMakerWorldUrl(input: string): ModelReference | undefined {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return undefined;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !hosts.has(url.hostname)) {
    return undefined;
  }
  if (url.username !== "" || url.password !== "" || url.port !== "") {
    return undefined;
  }
  const modelId = modelPath.exec(url.pathname)?.[1];
  if (modelId === undefined) {
    return undefined;
  }
  return { modelId, profileId: profileHash.exec(url.hash)?.[1] ?? null };
}
