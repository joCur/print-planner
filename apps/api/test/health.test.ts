import { createDatabase } from "@print-planner/db";
import { runMigrations } from "@print-planner/db/migrate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";

const { db, close } = createDatabase(loadConfig(process.env).DATABASE_URL);

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  await close();
});

describe("GET /api/health", () => {
  it("reports ok when the migrated database is reachable", async () => {
    const app = createApp({ db });

    const response = await app.request("/api/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });
});
