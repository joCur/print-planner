import { createMakerWorldSource, withModelCache } from "@print-planner/importers";
import { isRecorded, recordedCover, recordedDesign } from "@print-planner/importers/fixtures";
import { createFileSystemStorage } from "@print-planner/storage";
import type { Config } from "../src/config.ts";
import type { Mailer } from "../src/mail.ts";

// Stands in for MakerWorld at the HTTP boundary: recorded designs for recorded ids, 404 for any
// other id, and one small image for every cover. Every request is kept so tests can tell whether
// MakerWorld was asked at all.
export function makerWorldStandIn(config: Config) {
  const requests: URL[] = [];
  const designPath = /^\/v1\/design-service\/design\/([0-9]+)$/;

  const fetch: typeof globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push(url);
    if (url.origin === new URL(config.MAKERWORLD_API_URL).origin) {
      const modelId = designPath.exec(url.pathname)?.[1];
      if (modelId !== undefined && isRecorded(modelId)) {
        return Response.json(recordedDesign(modelId));
      }
      return Response.json({ code: 404, error: "not found" }, { status: 404 });
    }
    if (url.origin === new URL(config.MAKERWORLD_IMAGE_URL).origin) {
      return new Response(recordedCover, {
        headers: { "content-type": "application/octet-stream" },
      });
    }
    throw new TypeError(`Unexpected request to ${url.href}`);
  };

  return { fetch, requests };
}

export function testServices(
  config: Config,
  fetch = makerWorldStandIn(config).fetch,
  now: () => number = Date.now,
  mailer: Mailer | null = null,
) {
  return {
    modelSource: withModelCache(
      createMakerWorldSource({
        apiUrl: config.MAKERWORLD_API_URL,
        imageUrl: config.MAKERWORLD_IMAGE_URL,
        fetch,
      }),
      now,
    ),
    storage: createFileSystemStorage(config.UPLOAD_DIR),
    uploadMaxBytes: config.UPLOAD_MAX_MB * 1024 * 1024,
    downloadLinkSecret: config.DOWNLOAD_LINK_SECRET,
    mailer,
    now,
  };
}
