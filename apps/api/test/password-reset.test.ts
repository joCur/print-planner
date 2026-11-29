import { randomUUID } from "node:crypto";
import { createDatabase } from "@print-planner/db";
import { runMigrations } from "@print-planner/db/migrate";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import type { MailMessage } from "../src/mail.ts";
import { testServices } from "./services.ts";

const config = loadConfig(process.env);
const { db, close } = createDatabase(config.DATABASE_URL);

// Stands in for the SMTP server: every email the app would send is kept here instead.
const sent: MailMessage[] = [];
const mailer = {
  send: async (message: MailMessage) => {
    sent.push(message);
  },
};

const appWithMail = createApp({
  db,
  registrationEnabled: true,
  ...testServices(config, undefined, Date.now, mailer),
});
const appWithoutMail = createApp({ db, registrationEnabled: true, ...testServices(config) });

const password = "correct horse battery";
const newPassword = "a brand new passphrase";

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  await close();
});

beforeEach(() => {
  sent.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

function uniqueEmail(): string {
  return `user-${randomUUID()}@example.com`;
}

type App = ReturnType<typeof createApp>;

function post(app: App, path: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: config.BETTER_AUTH_URL },
      body: JSON.stringify(body),
    }),
  );
}

async function signUp(email: string): Promise<void> {
  const response = await post(appWithMail, "/api/auth/sign-up/email", {
    email,
    password,
    name: "",
  });
  expect(response.status).toBe(200);
}

function signIn(email: string, attempt: string): Promise<Response> {
  return post(appWithMail, "/api/auth/sign-in/email", { email, password: attempt });
}

function requestReset(app: App, email: string): Promise<Response> {
  return post(app, "/api/auth/request-password-reset", { email });
}

function resetPassword(token: string, password: string): Promise<Response> {
  return post(appWithMail, "/api/auth/reset-password", { token, newPassword: password });
}

function linkIn(message: MailMessage): URL {
  const href = /https?:\/\/\S+/.exec(message.text)?.[0];
  if (href === undefined) {
    throw new Error(`The email contains no link: ${message.text}`);
  }
  return new URL(href);
}

function tokenIn(message: MailMessage): string {
  const token = linkIn(message).searchParams.get("token");
  if (token === null) {
    throw new Error("The reset link carries no token");
  }
  return token;
}

async function onlyMailTo(email: string): Promise<MailMessage> {
  expect(sent).toHaveLength(1);
  const [message] = sent;
  if (!message) {
    throw new Error("No email was sent");
  }
  expect(message.to).toBe(email);
  return message;
}

describe("with a mail server configured", () => {
  it("emails a reset link to an existing account", async () => {
    const email = uniqueEmail();
    await signUp(email);

    const response = await requestReset(appWithMail, email);

    expect(response.status).toBe(200);
    const message = await onlyMailTo(email);
    const link = linkIn(message);
    expect(link.origin).toBe(new URL(config.BETTER_AUTH_URL).origin);
    expect(link.pathname).toBe("/reset-password");
  });

  it("sets a new password with the link, after which only the new password signs in", async () => {
    const email = uniqueEmail();
    await signUp(email);
    await requestReset(appWithMail, email);
    const token = tokenIn(await onlyMailTo(email));

    const response = await resetPassword(token, newPassword);

    expect(response.status).toBe(200);
    expect((await signIn(email, newPassword)).status).toBe(200);
    expect((await signIn(email, password)).status).toBe(401);
  });

  it("accepts a link only once", async () => {
    const email = uniqueEmail();
    await signUp(email);
    await requestReset(appWithMail, email);
    const token = tokenIn(await onlyMailTo(email));
    await resetPassword(token, newPassword);

    const response = await resetPassword(token, "yet another passphrase");

    expect(response.status).toBe(400);
    expect((await signIn(email, newPassword)).status).toBe(200);
  });

  it("refuses a link after an hour", async () => {
    const email = uniqueEmail();
    await signUp(email);
    await requestReset(appWithMail, email);
    const token = tokenIn(await onlyMailTo(email));

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61 * 60 * 1000);
    const response = await resetPassword(token, newPassword);
    vi.useRealTimers();

    expect(response.status).toBe(400);
    expect((await signIn(email, password)).status).toBe(200);
  });

  it("answers an unknown email exactly like a known one and sends nothing", async () => {
    const known = uniqueEmail();
    await signUp(known);
    const knownResponse = await requestReset(appWithMail, known);
    sent.length = 0;

    const unknownResponse = await requestReset(appWithMail, uniqueEmail());

    expect(unknownResponse.status).toBe(knownResponse.status);
    expect(await unknownResponse.json()).toEqual(await knownResponse.json());
    expect(sent).toHaveLength(0);
  });
});

describe("without a mail server", () => {
  it("reports password reset as unavailable and refuses reset requests", async () => {
    const email = uniqueEmail();
    await signUp(email);

    const availability = await appWithoutMail.request("/api/password-reset");
    const response = await requestReset(appWithoutMail, email);

    expect(await availability.json()).toEqual({ enabled: false });
    expect(response.status).toBe(400);
  });
});
