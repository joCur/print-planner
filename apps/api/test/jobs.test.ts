import { randomUUID } from "node:crypto";
import { jobSchema, projectSchema } from "@print-planner/contracts";
import { createDatabase } from "@print-planner/db";
import { runMigrations } from "@print-planner/db/migrate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";

const config = loadConfig(process.env);
const { db, close } = createDatabase(config.DATABASE_URL);
const app = createApp({ db, registrationEnabled: true });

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

// Creates a project, queues it and returns the ids of the new jobs.
async function queuedJobIds(cookie: string, title: string, quantity = 1): Promise<string[]> {
  const created = await app.request("/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ title, plates: [{ estimatedMinutes: 30, filamentGrams: 10 }] }),
  });
  expect(created.status).toBe(201);
  const { id } = projectSchema.parse(await created.json());
  const queued = await app.request(`/api/projects/${id}/jobs`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ quantity }),
  });
  expect(queued.status).toBe(201);
  return z
    .array(jobSchema)
    .parse(await queued.json())
    .map((job) => job.id);
}

function changeStatus(cookie: string, id: string | undefined, status: string): Promise<Response> {
  if (id === undefined) {
    throw new Error("The test set up fewer jobs than it uses");
  }
  return Promise.resolve(
    app.request(`/api/jobs/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ status }),
    }),
  );
}

async function changedStatus(cookie: string, id: string | undefined, status: string) {
  const response = await changeStatus(cookie, id, status);
  expect(response.status).toBe(200);
  return jobSchema.parse(await response.json());
}

async function list(cookie: string, path: "queue" | "printed") {
  const response = await app.request(`/api/${path}`, { headers: { cookie } });
  expect(response.status).toBe(200);
  return z.array(jobSchema).parse(await response.json());
}

async function listIdeas(cookie: string) {
  const response = await app.request("/api/ideas", { headers: { cookie } });
  expect(response.status).toBe(200);
  return z.array(projectSchema).parse(await response.json());
}

const titles = (jobs: { project: { title: string } }[]) => jobs.map((job) => job.project.title);

describe("starting a job", () => {
  it("sets it in progress and keeps it at its place in the queue", async () => {
    const cookie = await signedInUser();
    await queuedJobIds(cookie, "A");
    const [b] = await queuedJobIds(cookie, "B");
    await queuedJobIds(cookie, "C");

    const started = await changedStatus(cookie, b, "in_progress");

    expect(started.status).toBe("in_progress");
    const queue = await list(cookie, "queue");
    expect(queue.map((job) => [job.project.title, job.status])).toEqual([
      ["A", "queued"],
      ["B", "in_progress"],
      ["C", "queued"],
    ]);
  });
});

describe("marking a job done", () => {
  it.each([
    { name: "a queued job", steps: ["done"] },
    { name: "a job in progress", steps: ["in_progress", "done"] },
  ])("moves $name from the queue to Printed with the completion date", async ({ steps }) => {
    const cookie = await signedInUser();
    const [job] = await queuedJobIds(cookie, "Desk organiser");
    await queuedJobIds(cookie, "Cable clip");
    const before = Date.now();

    for (const status of steps) {
      await changedStatus(cookie, job, status);
    }

    const after = Date.now();
    expect(titles(await list(cookie, "queue"))).toEqual(["Cable clip"]);
    const printed = await list(cookie, "printed");
    expect(printed.map((done) => [done.id, done.status])).toEqual([[job, "done"]]);
    const completedAt = Date.parse(printed[0]?.completedAt ?? "");
    expect(completedAt).toBeGreaterThanOrEqual(before);
    expect(completedAt).toBeLessThanOrEqual(after);
  });

  it("refuses a job that is already done and keeps its completion date", async () => {
    const cookie = await signedInUser();
    const [job] = await queuedJobIds(cookie, "Desk organiser");
    const { completedAt } = await changedStatus(cookie, job, "done");

    for (const status of ["done", "in_progress"]) {
      expect((await changeStatus(cookie, job, status)).status).toBe(409);
    }

    expect((await list(cookie, "printed")).map((done) => done.completedAt)).toEqual([completedAt]);
    expect(await list(cookie, "queue")).toEqual([]);
  });
});

describe("Printed", () => {
  it("lists done jobs newest first", async () => {
    const cookie = await signedInUser();
    const [a] = await queuedJobIds(cookie, "A");
    const [b] = await queuedJobIds(cookie, "B");
    const [c] = await queuedJobIds(cookie, "C");

    for (const id of [b, c, a]) {
      await changedStatus(cookie, id, "done");
    }

    expect(titles(await list(cookie, "printed"))).toEqual(["A", "C", "B"]);
  });

  it("holds a project whose jobs are all done, which Ideas does not", async () => {
    const cookie = await signedInUser();
    const jobs = await queuedJobIds(cookie, "Desk organiser", 2);

    for (const id of jobs) {
      await changedStatus(cookie, id, "done");
    }

    expect(await listIdeas(cookie)).toEqual([]);
    expect(await list(cookie, "queue")).toEqual([]);
    expect(titles(await list(cookie, "printed"))).toEqual(["Desk organiser", "Desk organiser"]);
  });
});

describe("jobs of another user", () => {
  it("cannot be started or marked done", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const [job] = await queuedJobIds(owner, "Not yours");

    for (const status of ["in_progress", "done"]) {
      expect((await changeStatus(other, job, status)).status).toBe(404);
    }

    expect((await list(owner, "queue")).map((queued) => queued.status)).toEqual(["queued"]);
    expect(await list(other, "printed")).toEqual([]);
  });

  it("are not in Printed", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const [job] = await queuedJobIds(owner, "Not yours");
    await changedStatus(owner, job, "done");

    expect(await list(other, "printed")).toEqual([]);
  });

  it("answers 404, not a server error, for an id that is not a job id", async () => {
    const cookie = await signedInUser();

    expect((await changeStatus(cookie, "not-a-uuid", "done")).status).toBe(404);
  });
});
