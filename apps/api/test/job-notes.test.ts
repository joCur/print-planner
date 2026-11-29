import { randomUUID } from "node:crypto";
import { jobSchema, projectDetailSchema, projectSchema } from "@print-planner/contracts";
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

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  await close();
});

async function signedInUser(): Promise<string> {
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: config.BETTER_AUTH_URL },
    body: JSON.stringify({
      email: `user-${randomUUID()}@example.com`,
      password: "correct horse battery",
      name: "",
    }),
  });
  const cookie = response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0] ?? "")
    .find((pair) => pair.startsWith("better-auth.session_token="));
  if (!cookie) {
    throw new Error(`Sign-up returned no session cookie (status ${response.status})`);
  }
  return cookie;
}

async function createdProjectId(cookie: string): Promise<string> {
  const created = await app.request("/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ title: "Vase", plates: [{ estimatedMinutes: 30, filamentGrams: 10 }] }),
  });
  expect(created.status).toBe(201);
  return projectSchema.parse(await created.json()).id;
}

function queue(cookie: string, projectId: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(`/api/projects/${projectId}/jobs`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    }),
  );
}

async function queuedJobIds(cookie: string, projectId: string, body: unknown): Promise<string[]> {
  const response = await queue(cookie, projectId, body);
  expect(response.status).toBe(201);
  return z
    .array(jobSchema)
    .parse(await response.json())
    .map((job) => job.id);
}

function setNote(cookie: string, jobId: string | undefined, note: unknown): Promise<Response> {
  if (jobId === undefined) {
    throw new Error("The test set up fewer jobs than it uses");
  }
  return Promise.resolve(
    app.request(`/api/jobs/${jobId}/note`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ note }),
    }),
  );
}

async function list(cookie: string, path: "queue" | "printed") {
  const response = await app.request(`/api/${path}`, { headers: { cookie } });
  expect(response.status).toBe(200);
  return z.array(jobSchema).parse(await response.json());
}

const notes = (jobs: { note: string | null }[]) => jobs.map((job) => job.note);

describe("queuing with a note", () => {
  it("gives every job of the confirmation the note", async () => {
    const cookie = await signedInUser();
    const projectId = await createdProjectId(cookie);

    await queuedJobIds(cookie, projectId, { quantity: 2, note: "Gift for Anna" });

    expect(notes(await list(cookie, "queue"))).toEqual(["Gift for Anna", "Gift for Anna"]);
  });

  it("queues jobs without a note when none is given", async () => {
    const cookie = await signedInUser();
    const projectId = await createdProjectId(cookie);

    await queuedJobIds(cookie, projectId, { quantity: 1 });
    await queuedJobIds(cookie, projectId, { quantity: 1, note: "  " });

    expect(notes(await list(cookie, "queue"))).toEqual([null, null]);
  });
});

describe("changing a job's note", () => {
  it("changes that job only", async () => {
    const cookie = await signedInUser();
    const projectId = await createdProjectId(cookie);
    const [first, second] = await queuedJobIds(cookie, projectId, {
      quantity: 2,
      note: "Gift for Anna",
    });

    const response = await setNote(cookie, second, "Gift for Ben");

    expect(response.status).toBe(200);
    expect(jobSchema.parse(await response.json()).note).toBe("Gift for Ben");
    const queued = await list(cookie, "queue");
    expect(queued.map((job) => [job.id, job.note])).toEqual([
      [first, "Gift for Anna"],
      [second, "Gift for Ben"],
    ]);
  });

  it.each([
    ["an empty note", ""],
    ["a blank note", "   "],
    ["no note", null],
  ])("removes the note when given %s", async (_case, note) => {
    const cookie = await signedInUser();
    const projectId = await createdProjectId(cookie);
    const [id] = await queuedJobIds(cookie, projectId, { quantity: 1, note: "Gift for Anna" });

    expect((await setNote(cookie, id, note)).status).toBe(200);

    expect(notes(await list(cookie, "queue"))).toEqual([null]);
  });
});

describe("a note on a finished job", () => {
  it("shows under Printed and on the project page", async () => {
    const cookie = await signedInUser();
    const projectId = await createdProjectId(cookie);
    const [id] = await queuedJobIds(cookie, projectId, { quantity: 1, note: "Gift for Anna" });

    const done = await app.request(`/api/jobs/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ status: "done" }),
    });
    expect(done.status).toBe(200);

    expect(notes(await list(cookie, "printed"))).toEqual(["Gift for Anna"]);
    const page = await app.request(`/api/projects/${projectId}`, { headers: { cookie } });
    expect(notes(projectDetailSchema.parse(await page.json()).jobs)).toEqual(["Gift for Anna"]);
  });
});

describe("the length of a note", () => {
  const tooLong = "a".repeat(201);

  it("accepts 200 characters when queuing and when editing", async () => {
    const cookie = await signedInUser();
    const projectId = await createdProjectId(cookie);
    const [id] = await queuedJobIds(cookie, projectId, { quantity: 1, note: "a".repeat(200) });
    expect(notes(await list(cookie, "queue"))).toEqual(["a".repeat(200)]);

    expect((await setNote(cookie, id, "b".repeat(200))).status).toBe(200);

    expect(notes(await list(cookie, "queue"))).toEqual(["b".repeat(200)]);
  });

  it("refuses a longer note when queuing and creates no job", async () => {
    const cookie = await signedInUser();
    const projectId = await createdProjectId(cookie);

    const response = await queue(cookie, projectId, { quantity: 1, note: tooLong });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "validation_failed" });
    expect(await list(cookie, "queue")).toEqual([]);
  });

  it("refuses a longer note when editing and keeps the note", async () => {
    const cookie = await signedInUser();
    const projectId = await createdProjectId(cookie);
    const [id] = await queuedJobIds(cookie, projectId, { quantity: 1, note: "Gift for Anna" });

    const response = await setNote(cookie, id, tooLong);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "validation_failed" });
    expect(notes(await list(cookie, "queue"))).toEqual(["Gift for Anna"]);
  });
});

describe("another user's job", () => {
  it("is not found and keeps its note", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const projectId = await createdProjectId(owner);
    const [id] = await queuedJobIds(owner, projectId, { quantity: 1, note: "Gift for Anna" });

    expect((await setNote(other, id, "Mine now")).status).toBe(404);

    expect(notes(await list(owner, "queue"))).toEqual(["Gift for Anna"]);
  });
});
