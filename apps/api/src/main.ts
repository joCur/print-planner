import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createDatabase } from "@print-planner/db";
import { runMigrations } from "@print-planner/db/migrate";
import { createMakerWorldSource, withModelCache } from "@print-planner/importers";
import { createFileSystemStorage } from "@print-planner/storage";
import { Hono } from "hono";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig(process.env);
const { db } = createDatabase(config.DATABASE_URL);

await runMigrations(db);

const server = new Hono().route(
  "/",
  createApp({
    db,
    registrationEnabled: config.REGISTRATION_ENABLED,
    modelSource: withModelCache(
      createMakerWorldSource({
        apiUrl: config.MAKERWORLD_API_URL,
        imageUrl: config.MAKERWORLD_IMAGE_URL,
        fetch: globalThis.fetch,
      }),
      Date.now,
    ),
    storage: createFileSystemStorage(config.UPLOAD_DIR),
    now: Date.now,
  }),
);

// The API serves the built web app in production; in development Vite serves it.
if (config.WEB_DIST_DIR) {
  const webDistDir = config.WEB_DIST_DIR;
  const indexHtml = await readFile(join(webDistDir, "index.html"), "utf8");
  server.use("*", serveStatic({ root: webDistDir }));
  server.get("*", (c) => (c.req.path.startsWith("/api/") ? c.notFound() : c.html(indexHtml)));
}

serve({ fetch: server.fetch, port: config.PORT }, (info) => {
  console.log(`Print Planner listening on port ${info.port}`);
});
