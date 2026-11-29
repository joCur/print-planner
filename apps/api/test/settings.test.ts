import { randomUUID } from "node:crypto";
import { settingsSchema } from "@print-planner/contracts";
import { createDatabase } from "@print-planner/db";
import { runMigrations } from "@print-planner/db/migrate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { testServices } from "./services.ts";

const config = loadConfig(process.env);
const { db, close } = createDatabase(config.DATABASE_URL);
const app = createApp({ db, registrationEnabled: true, ...testServices(config) });

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  await close();
});

const password = "correct horse battery";

async function sessionCookie(path: string, email: string): Promise<string> {
  const response = await app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", origin: config.BETTER_AUTH_URL },
    body: JSON.stringify({ email, password, name: "" }),
  });
  const cookie = response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0] ?? "")
    .find((pair) => pair.startsWith("better-auth.session_token="));
  if (!cookie) {
    throw new Error(`${path} returned no session cookie (status ${response.status})`);
  }
  return cookie;
}

async function settings(cookie: string) {
  const response = await app.request("/api/settings", { headers: { cookie } });
  expect(response.status).toBe(200);
  return settingsSchema.parse(await response.json());
}

describe("a user's settings", () => {
  it("have no language and Ideas as the import destination until the user picks them", async () => {
    const cookie = await sessionCookie(
      "/api/auth/sign-up/email",
      `user-${randomUUID()}@example.com`,
    );

    expect(await settings(cookie)).toEqual({ language: null, importDestination: "ideas" });
  });

  it("keep the chosen language and destination for every later sign-in", async () => {
    const email = `user-${randomUUID()}@example.com`;
    const first = await sessionCookie("/api/auth/sign-up/email", email);
    const saved = await app.request("/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: first },
      body: JSON.stringify({ language: "de", importDestination: "queue" }),
    });
    expect(saved.status).toBe(200);

    const later = await sessionCookie("/api/auth/sign-in/email", email);

    expect(later).not.toBe(first);
    expect(await settings(later)).toEqual({ language: "de", importDestination: "queue" });
  });
});
