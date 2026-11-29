import type { HealthResponse } from "@print-planner/contracts";
import { type Database, pingDatabase } from "@print-planner/db";
import { Hono } from "hono";

export function createApp({ db }: { db: Database }) {
  return new Hono().basePath("/api").get("/health", async (c) => {
    await pingDatabase(db);
    return c.json<HealthResponse>({ status: "ok" });
  });
}

export type AppType = ReturnType<typeof createApp>;
