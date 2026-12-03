import type {
  HealthResponse,
  PasswordResetResponse,
  RegistrationResponse,
  UploadLimit,
} from "@print-planner/contracts";
import { type Database, pingDatabase } from "@print-planner/db";
import type { ModelSource } from "@print-planner/importers";
import type { Storage } from "@print-planner/storage";
import { Hono } from "hono";
import { createAuth } from "./auth.ts";
import { createCollectionRoutes } from "./collections.ts";
import { createDownloadLinks } from "./download-links.ts";
import { createDownloadRoutes } from "./downloads.ts";
import { createImportRoutes } from "./imports.ts";
import { createJobRoutes, createPrintedRoutes } from "./jobs.ts";
import type { Mailer } from "./mail.ts";
import { createIdeaRoutes, createProjectRoutes } from "./projects.ts";
import { createQueueRoutes } from "./queue.ts";
import type { SessionVariables } from "./session.ts";
import { createSettingsRoutes } from "./settings.ts";

export function createApp({
  db,
  registrationEnabled,
  modelSource,
  storage,
  uploadMaxBytes,
  downloadLinkSecret,
  mailer,
  now,
}: {
  db: Database;
  registrationEnabled: boolean;
  modelSource: ModelSource;
  storage: Storage;
  uploadMaxBytes: number;
  downloadLinkSecret: string;
  // Null when no SMTP server is configured; password reset by email is then unavailable.
  mailer: Mailer | null;
  // The clock rate limits, caches and download links read; tests move it instead of waiting.
  now: () => number;
}) {
  const auth = createAuth(db, { registrationEnabled, mailer });
  const downloadLinks = createDownloadLinks(downloadLinkSecret, now);

  return (
    new Hono<{ Variables: SessionVariables }>()
      .basePath("/api")
      .get("/health", async (c) => {
        await pingDatabase(db);
        return c.json<HealthResponse>({ status: "ok" });
      })
      .get("/registration", (c) => c.json<RegistrationResponse>({ enabled: registrationEnabled }))
      .get("/password-reset", (c) => c.json<PasswordResetResponse>({ enabled: mailer !== null }))
      .on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw))
      .route("/downloads", createDownloadRoutes(db, storage, downloadLinks))
      // Registered after the public routes above, so every other API route requires a session.
      .use("*", async (c, next) => {
        const current = await auth.api.getSession({ headers: c.req.raw.headers });
        if (!current) {
          return c.body(null, 401);
        }
        c.set("userId", current.user.id);
        await next();
      })
      .get("/upload-limit", (c) => c.json<UploadLimit>({ maxBytes: uploadMaxBytes }))
      .route("/projects", createProjectRoutes(db, storage, uploadMaxBytes, downloadLinks))
      .route("/imports", createImportRoutes(db, modelSource, storage, now))
      .route("/ideas", createIdeaRoutes(db))
      .route("/collections", createCollectionRoutes(db))
      .route("/queue", createQueueRoutes(db))
      .route("/jobs", createJobRoutes(db))
      .route("/printed", createPrintedRoutes(db))
      .route("/settings", createSettingsRoutes(db))
  );
}

export type AppType = ReturnType<typeof createApp>;
