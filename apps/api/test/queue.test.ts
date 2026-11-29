import { randomUUID } from "node:crypto";
import { jobSchema, projectSchema } from "@print-planner/contracts";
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

async function createdProjectId(cookie: string, title: string, minutes: number[] = []) {
  const response = await app.request("/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      title,
      plates: minutes.map((estimatedMinutes) => ({ estimatedMinutes, filamentGrams: 10 })),
    }),
  });
  expect(response.status).toBe(201);
  return projectSchema.parse(await response.json()).id;
}

function queueProject(cookie: string, id: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(`/api/projects/${id}/jobs`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    }),
  );
}

async function queued(cookie: string, id: string, quantity: number) {
  const response = await queueProject(cookie, id, { quantity });
  expect(response.status).toBe(201);
}

async function listQueue(cookie: string) {
  const response = await app.request("/api/queue", { headers: { cookie } });
  expect(response.status).toBe(200);
  return z.array(jobSchema).parse(await response.json());
}

function reorderQueue(cookie: string, jobIds: unknown): Promise<Response> {
  return Promise.resolve(
    app.request("/api/queue", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ jobIds }),
    }),
  );
}

async function listIdeas(cookie: string) {
  const response = await app.request("/api/ideas", { headers: { cookie } });
  expect(response.status).toBe(200);
  return z.array(projectSchema).parse(await response.json());
}

describe("queuing a project with a quantity", () => {
  it("adds that many queued jobs at the end of the queue and takes the project out of Ideas", async () => {
    const cookie = await signedInUser();
    const earlier = await createdProjectId(cookie, "Cable clip");
    const idea = await createdProjectId(cookie, "Hook");
    const id = await createdProjectId(cookie, "Desk organiser");
    await queued(cookie, earlier, 1);

    const response = await queueProject(cookie, id, { quantity: 3 });

    expect(response.status).toBe(201);
    const queue = await listQueue(cookie);
    expect(queue.map((job) => [job.project.id, job.status])).toEqual([
      [earlier, "queued"],
      [id, "queued"],
      [id, "queued"],
      [id, "queued"],
    ]);
    expect(new Set(queue.map((job) => job.id)).size).toBe(4);
    expect((await listIdeas(cookie)).map((project) => project.id)).toEqual([idea]);
  });

  it.each([
    { name: "zero", body: { quantity: 0 } },
    { name: "a negative quantity", body: { quantity: -2 } },
    { name: "a fraction", body: { quantity: 2.5 } },
    { name: "a number in a string", body: { quantity: "3" } },
    { name: "no quantity", body: {} },
  ])("refuses $name and creates no job", async ({ body }) => {
    const cookie = await signedInUser();
    const id = await createdProjectId(cookie, "Desk organiser");

    const response = await queueProject(cookie, id, body);

    expect(response.status).toBe(400);
    expect(await listQueue(cookie)).toEqual([]);
    expect((await listIdeas(cookie)).map((project) => project.id)).toEqual([id]);
  });
});

describe("the queue", () => {
  it("lists the jobs in queue order with title and estimated time", async () => {
    const cookie = await signedInUser();
    const first = await createdProjectId(cookie, "Desk organiser", [95, 20]);
    const second = await createdProjectId(cookie, "Cable clip", [15]);
    await queued(cookie, first, 1);
    await queued(cookie, second, 2);

    const queue = await listQueue(cookie);

    expect(queue.map(({ project }) => [project.title, project.totalMinutes])).toEqual([
      ["Desk organiser", 115],
      ["Cable clip", 15],
      ["Cable clip", 15],
    ]);
  });
});

describe("reordering the queue", () => {
  it("moves the last job to the front and keeps that order on the next read", async () => {
    const cookie = await signedInUser();
    for (const title of ["A", "B", "C"]) {
      await queued(cookie, await createdProjectId(cookie, title), 1);
    }
    const [a, b, c] = (await listQueue(cookie)).map((job) => job.id);

    const response = await reorderQueue(cookie, [c, a, b]);

    expect(response.status).toBe(200);
    const titles = (jobs: { project: { title: string } }[]) => jobs.map((job) => job.project.title);
    expect(titles(z.array(jobSchema).parse(await response.json()))).toEqual(["C", "A", "B"]);
    expect(titles(await listQueue(cookie))).toEqual(["C", "A", "B"]);
  });

  it("puts jobs queued afterwards behind the reordered ones", async () => {
    const cookie = await signedInUser();
    await queued(cookie, await createdProjectId(cookie, "A"), 1);
    await queued(cookie, await createdProjectId(cookie, "B"), 1);
    const [a, b] = (await listQueue(cookie)).map((job) => job.id);
    expect((await reorderQueue(cookie, [b, a])).status).toBe(200);

    await queued(cookie, await createdProjectId(cookie, "C"), 1);

    expect((await listQueue(cookie)).map((job) => job.project.title)).toEqual(["B", "A", "C"]);
  });

  it.each([
    { name: "leaves out a job", status: 409, order: ([a, b]: string[]) => [b, a] },
    { name: "names a job twice", status: 409, order: ([a, b, c]: string[]) => [c, c, a, b] },
    { name: "is not a list of job ids", status: 400, order: () => "C, A, B" },
  ])("refuses an order that $name and keeps the queue as it was", async ({ status, order }) => {
    const cookie = await signedInUser();
    for (const title of ["A", "B", "C"]) {
      await queued(cookie, await createdProjectId(cookie, title), 1);
    }
    const ids = (await listQueue(cookie)).map((job) => job.id);

    const response = await reorderQueue(cookie, order(ids));

    expect(response.status).toBe(status);
    expect((await listQueue(cookie)).map((job) => job.project.title)).toEqual(["A", "B", "C"]);
  });
});

describe("deleting a queued project", () => {
  it("removes its jobs from the queue", async () => {
    const cookie = await signedInUser();
    const kept = await createdProjectId(cookie, "Cable clip");
    const id = await createdProjectId(cookie, "Desk organiser");
    await queued(cookie, id, 2);
    await queued(cookie, kept, 1);

    const response = await app.request(`/api/projects/${id}`, {
      method: "DELETE",
      headers: { cookie },
    });

    expect(response.status).toBe(204);
    expect((await listQueue(cookie)).map((job) => job.project.id)).toEqual([kept]);
  });
});

describe("jobs of another user", () => {
  it("are not in the queue", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    await queued(owner, await createdProjectId(owner, "Not yours"), 2);

    expect(await listQueue(other)).toEqual([]);
  });

  it("cannot be created for a project of someone else", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const id = await createdProjectId(owner, "Not yours");

    const response = await queueProject(other, id, { quantity: 1 });

    expect(response.status).toBe(404);
    expect(await listQueue(owner)).toEqual([]);
    expect(await listQueue(other)).toEqual([]);
    expect((await listIdeas(owner)).map((project) => project.id)).toEqual([id]);
  });

  it("keep their order when someone else reorders", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    for (const title of ["A", "B", "C"]) {
      await queued(owner, await createdProjectId(owner, title), 1);
      await queued(other, await createdProjectId(other, title), 1);
    }
    const [a, b, c] = (await listQueue(other)).map((job) => job.id);

    expect((await reorderQueue(other, [c, a, b])).status).toBe(200);

    expect((await listQueue(owner)).map((job) => job.project.title)).toEqual(["A", "B", "C"]);
    expect((await listQueue(other)).map((job) => job.project.title)).toEqual(["C", "A", "B"]);
  });

  it("cannot be moved by a reorder, which changes no order at all", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    await queued(owner, await createdProjectId(owner, "Not yours"), 1);
    await queued(owner, await createdProjectId(owner, "Also not yours"), 1);
    await queued(other, await createdProjectId(other, "Mine"), 1);
    await queued(other, await createdProjectId(other, "Also mine"), 1);
    const foreign = (await listQueue(owner)).map((job) => job.id);
    const [mine, alsoMine] = (await listQueue(other)).map((job) => job.id);

    for (const order of [
      [alsoMine, mine, foreign[0]],
      [alsoMine, foreign[0]],
      [foreign[1], foreign[0]],
    ]) {
      expect((await reorderQueue(other, order)).status).toBe(409);
    }

    expect((await listQueue(owner)).map((job) => job.project.title)).toEqual([
      "Not yours",
      "Also not yours",
    ]);
    expect((await listQueue(other)).map((job) => job.project.title)).toEqual(["Mine", "Also mine"]);
  });

  it("answers 404, not a server error, for an id that is not a project id", async () => {
    const cookie = await signedInUser();

    expect((await queueProject(cookie, "not-a-uuid", { quantity: 1 })).status).toBe(404);
  });
});
