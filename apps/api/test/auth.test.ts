import { randomUUID } from "node:crypto";
import { createDatabase } from "@print-planner/db";
import { runMigrations } from "@print-planner/db/migrate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { testServices } from "./services.ts";

const config = loadConfig(process.env);
const { db, close } = createDatabase(config.DATABASE_URL);
const app = createApp({
  db,
  registrationEnabled: config.REGISTRATION_ENABLED,
  ...testServices(config),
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

function post(path: string, body: unknown, cookie?: string): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: config.BETTER_AUTH_URL,
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

function sessionCookie(response: Response): string | undefined {
  return response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0] ?? "")
    .find((pair) => pair.startsWith("better-auth.session_token=") && !pair.endsWith("="));
}

function signUp(email: string): Promise<Response> {
  return post("/api/auth/sign-up/email", { email, password, name: "" });
}

function signIn(email: string, attempt: string): Promise<Response> {
  return post("/api/auth/sign-in/email", { email, password: attempt });
}

const sessionBody = z.object({ user: z.object({ email: z.string() }) }).nullable();

async function signedInEmail(cookie: string): Promise<string | undefined> {
  const response = await app.request("/api/auth/get-session", { headers: { cookie } });
  const body = sessionBody.parse(await response.json());
  return body?.user.email;
}

async function accountsWithEmail(email: string) {
  return db.query.user.findMany({ where: (row, { eq }) => eq(row.email, email) });
}

async function sessionCount(email: string): Promise<number> {
  const [account] = await accountsWithEmail(email);
  if (!account) {
    throw new Error(`No account exists for ${email}`);
  }
  const sessions = await db.query.session.findMany({
    where: (row, { eq }) => eq(row.userId, account.id),
  });
  return sessions.length;
}

describe("sign up", () => {
  it("signs in a new account straight away", async () => {
    const email = uniqueEmail();

    const response = await signUp(email);

    expect(response.status).toBe(200);
    const cookie = sessionCookie(response);
    expect(cookie).toBeDefined();
    expect(await signedInEmail(cookie ?? "")).toBe(email);
  });

  it.each([
    { name: "the same spelling", variant: (email: string) => email },
    { name: "different letter case", variant: (email: string) => email.toUpperCase() },
  ])("refuses an email that already has an account, written in $name", async ({ variant }) => {
    const email = uniqueEmail();
    await signUp(email);

    const response = await signUp(variant(email));

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(sessionCookie(response)).toBeUndefined();
    expect(await accountsWithEmail(email)).toHaveLength(1);
  });
});

describe("sign in", () => {
  it("signs in with the correct password", async () => {
    const email = uniqueEmail();
    await signUp(email);

    const response = await signIn(email, password);

    expect(response.status).toBe(200);
    expect(await signedInEmail(sessionCookie(response) ?? "")).toBe(email);
  });

  it("rejects a wrong password without creating a session", async () => {
    const email = uniqueEmail();
    await signUp(email);
    const sessionsBefore = await sessionCount(email);

    const response = await signIn(email, "wrong password entirely");

    expect(response.status).toBe(401);
    expect(sessionCookie(response)).toBeUndefined();
    expect(await sessionCount(email)).toBe(sessionsBefore);
  });
});

describe("API routes other than health and auth", () => {
  const routes = [
    { method: "GET", path: "/api/projects" },
    { method: "POST", path: "/api/queue" },
    { method: "DELETE", path: "/api/projects/some-id" },
  ];

  it.each(routes)("answer 401 to $method $path without a session", async ({ method, path }) => {
    const response = await app.request(path, { method });

    expect(response.status).toBe(401);
  });

  it.each(routes)("let $method $path through with a session", async ({ method, path }) => {
    const signUpResponse = await signUp(uniqueEmail());
    const cookie = sessionCookie(signUpResponse) ?? "";

    const response = await app.request(path, { method, headers: { cookie } });

    expect(response.status).not.toBe(401);
  });

  it("answer 401 after the session was signed out", async () => {
    const cookie = sessionCookie(await signUp(uniqueEmail())) ?? "";

    const signOutResponse = await post("/api/auth/sign-out", {}, cookie);

    expect(signOutResponse.status).toBe(200);
    const response = await app.request("/api/projects", { headers: { cookie } });
    expect(response.status).toBe(401);
  });
});
