import { randomUUID } from "node:crypto";
import { createDatabase } from "@print-planner/db";
import { runMigrations } from "@print-planner/db/migrate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { testServices } from "./services.ts";

const { REGISTRATION_ENABLED: _ignored, ...envWithoutSwitch } = process.env;
const closedConfig = loadConfig({ ...envWithoutSwitch, REGISTRATION_ENABLED: "false" });
const unsetConfig = loadConfig(envWithoutSwitch);

const { db, close } = createDatabase(closedConfig.DATABASE_URL);
const closedApp = createApp({
  db,
  registrationEnabled: closedConfig.REGISTRATION_ENABLED,
  ...testServices(closedConfig),
});
const unsetApp = createApp({
  db,
  registrationEnabled: unsetConfig.REGISTRATION_ENABLED,
  ...testServices(unsetConfig),
});

const password = "correct horse battery";

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  await close();
});

function uniqueEmail(): string {
  return `user-${randomUUID()}@example.com`;
}

function post(app: ReturnType<typeof createApp>, path: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: closedConfig.BETTER_AUTH_URL },
      body: JSON.stringify(body),
    }),
  );
}

function signUp(app: ReturnType<typeof createApp>, email: string): Promise<Response> {
  return post(app, "/api/auth/sign-up/email", { email, password, name: "" });
}

function hasSessionCookie(response: Response): boolean {
  return response.headers
    .getSetCookie()
    .some(
      (header) =>
        header.startsWith("better-auth.session_token=") &&
        !header.startsWith("better-auth.session_token=;"),
    );
}

async function accountsWithEmail(email: string) {
  return db.query.user.findMany({ where: (row, { eq }) => eq(row.email, email) });
}

describe("with REGISTRATION_ENABLED=false", () => {
  it("refuses sign-up with 403 and creates no account", async () => {
    const email = uniqueEmail();

    const response = await signUp(closedApp, email);

    expect(response.status).toBe(403);
    expect(hasSessionCookie(response)).toBe(false);
    expect(await accountsWithEmail(email)).toHaveLength(0);
  });

  it("still signs in an existing account", async () => {
    const email = uniqueEmail();
    await signUp(unsetApp, email);

    const response = await post(closedApp, "/api/auth/sign-in/email", { email, password });

    expect(response.status).toBe(200);
    expect(hasSessionCookie(response)).toBe(true);
  });
});

describe("with REGISTRATION_ENABLED unset", () => {
  it("lets someone sign up", async () => {
    const email = uniqueEmail();

    const response = await signUp(unsetApp, email);

    expect(response.status).toBe(200);
    expect(await accountsWithEmail(email)).toHaveLength(1);
  });
});
