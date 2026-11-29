import { createServer } from "node:http";
import { isRecorded, recordedCover, recordedDesign } from "@print-planner/importers/fixtures";

// Answers like MakerWorld from the recorded fixtures, so end-to-end tests never touch the network.
// Cover URLs are rewritten to this server, which serves one small image for each of them.
const port = Number(process.argv[2]);
const origin = `http://localhost:${port}`;
const designPath = /^\/v1\/design-service\/design\/([0-9]+)$/;
const recordedImageOrigin = "https://makerworld.bblmw.com";
// A model id this stand-in answers with a server error, the way a failing MakerWorld would.
const failingModelId = "1000500";

createServer((request, response) => {
  const path = new URL(request.url ?? "/", origin).pathname;
  if (path === "/health") {
    response.writeHead(204).end();
    return;
  }
  const modelId = designPath.exec(path)?.[1];
  if (modelId !== undefined) {
    if (modelId === failingModelId) {
      response.writeHead(500, { "content-type": "application/json" });
      response.end(JSON.stringify({ code: 500, error: "internal error" }));
      return;
    }
    if (!isRecorded(modelId)) {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ code: 404, error: "not found" }));
      return;
    }
    const design = JSON.stringify(recordedDesign(modelId)).replaceAll(recordedImageOrigin, origin);
    response.writeHead(200, { "content-type": "application/json" }).end(design);
    return;
  }
  if (path.startsWith("/makerworld/")) {
    response.writeHead(200, { "content-type": "application/octet-stream" }).end(recordedCover);
    return;
  }
  response.writeHead(404).end();
}).listen(port);
