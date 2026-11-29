import type { HealthResponse } from "@print-planner/contracts";
import { type Database, pingDatabase } from "@print-planner/db";
import { Hono } from "hono";
import { createAuth } from "./auth.ts";

export function createApp({ db }: { db: Database }) {
  const auth = createAuth(db);

  return (
    new Hono()
      .basePath("/api")
      .get("/health", async (c) => {
        await pingDatabase(db);
        return c.json<HealthResponse>({ status: "ok" });
      })
      .on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw))
      // Registered after health and auth, so every other API route requires a session.
      .use("*", async (c, next) => {
        const current = await auth.api.getSession({ headers: c.req.raw.headers });
        if (!current) {
          return c.body(null, 401);
        }
        await next();
      })
  );
}

export type AppType = ReturnType<typeof createApp>;
