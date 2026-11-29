import type { HealthResponse, RegistrationResponse } from "@print-planner/contracts";
import { type Database, pingDatabase } from "@print-planner/db";
import type { ModelSource } from "@print-planner/importers";
import type { Storage } from "@print-planner/storage";
import { Hono } from "hono";
import { createAuth } from "./auth.ts";
import { createImportRoutes } from "./imports.ts";
import { createJobRoutes, createPrintedRoutes } from "./jobs.ts";
import { createIdeaRoutes, createProjectRoutes } from "./projects.ts";
import { createQueueRoutes } from "./queue.ts";
import type { SessionVariables } from "./session.ts";
import { createSettingsRoutes } from "./settings.ts";

export function createApp({
  db,
  registrationEnabled,
  modelSource,
  storage,
  now,
}: {
  db: Database;
  registrationEnabled: boolean;
  modelSource: ModelSource;
  storage: Storage;
  // The clock rate limits and caches read; tests move it instead of waiting.
  now: () => number;
}) {
  const auth = createAuth(db, { registrationEnabled });

  return (
    new Hono<{ Variables: SessionVariables }>()
      .basePath("/api")
      .get("/health", async (c) => {
        await pingDatabase(db);
        return c.json<HealthResponse>({ status: "ok" });
      })
      .get("/registration", (c) => c.json<RegistrationResponse>({ enabled: registrationEnabled }))
      .on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw))
      // Registered after health, registration and auth, so every other API route requires a session.
      .use("*", async (c, next) => {
        const current = await auth.api.getSession({ headers: c.req.raw.headers });
        if (!current) {
          return c.body(null, 401);
        }
        c.set("userId", current.user.id);
        await next();
      })
      .route("/projects", createProjectRoutes(db, storage))
      .route("/imports", createImportRoutes(db, modelSource, storage, now))
      .route("/ideas", createIdeaRoutes(db))
      .route("/queue", createQueueRoutes(db))
      .route("/jobs", createJobRoutes(db))
      .route("/printed", createPrintedRoutes(db))
      .route("/settings", createSettingsRoutes(db))
  );
}

export type AppType = ReturnType<typeof createApp>;
