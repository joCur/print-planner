import type { HealthResponse, RegistrationResponse } from "@print-planner/contracts";
import { type Database, pingDatabase } from "@print-planner/db";
import { Hono } from "hono";
import { createAuth } from "./auth.ts";
import { createProjectRoutes } from "./projects.ts";
import type { SessionVariables } from "./session.ts";

export function createApp({
  db,
  registrationEnabled,
}: {
  db: Database;
  registrationEnabled: boolean;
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
      .route("/projects", createProjectRoutes(db))
  );
}

export type AppType = ReturnType<typeof createApp>;
