import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { createDatabase } from "@print-planner/db";
import { runMigrations } from "@print-planner/db/migrate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { testServices } from "./services.ts";

const config = loadConfig(process.env);
const { db, close } = createDatabase(config.DATABASE_URL);
const app = createApp({ db, registrationEnabled: true, ...testServices(config) });

const command = join(import.meta.dirname, "../src/set-password.ts");
const password = "correct horse battery";
const newPassword = "a brand new passphrase";

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  await close();
});

function uniqueEmail(): string {
  return `user-${randomUUID()}@example.com`;
}

// Runs the command the way an operator pipes a password into it inside the container.
function setPassword(
  email: string,
  input: string,
): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [command, email], {
      env: process.env,
      stdio: ["pipe", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stderr }));
    child.stdin.end(input);
  });
}

function post(path: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: config.BETTER_AUTH_URL },
      body: JSON.stringify(body),
    }),
  );
}

function signIn(email: string, attempt: string): Promise<Response> {
  return post("/api/auth/sign-in/email", { email, password: attempt });
}

async function signUp(email: string): Promise<string> {
  const response = await post("/api/auth/sign-up/email", { email, password, name: "" });
  expect(response.status).toBe(200);
  const cookie = response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0] ?? "")
    .find((pair) => pair.startsWith("better-auth.session_token=") && !pair.endsWith("="));
  if (cookie === undefined) {
    throw new Error("Sign-up set no session cookie");
  }
  return cookie;
}

const sessionBody = z.object({ user: z.object({ email: z.string() }) }).nullable();

async function signedInEmail(cookie: string): Promise<string | undefined> {
  const response = await app.request("/api/auth/get-session", { headers: { cookie } });
  return sessionBody.parse(await response.json())?.user.email;
}

describe("setting a password from the command line", () => {
  it("lets the user sign in with the new password and ends their existing sessions", async () => {
    const email = uniqueEmail();
    const cookie = await signUp(email);

    const result = await setPassword(email, `${newPassword}\n`);

    expect(result.code).toBe(0);
    expect((await signIn(email, newPassword)).status).toBe(200);
    expect((await signIn(email, password)).status).toBe(401);
    expect(await signedInEmail(cookie)).toBeUndefined();
  });

  it("exits with an error for an unknown email and changes nothing", async () => {
    const email = uniqueEmail();
    const cookie = await signUp(email);

    const result = await setPassword(uniqueEmail(), `${newPassword}\n`);

    expect(result.code).not.toBe(0);
    expect(result.stderr).not.toBe("");
    expect((await signIn(email, password)).status).toBe(200);
    expect(await signedInEmail(cookie)).toBe(email);
  });
});
