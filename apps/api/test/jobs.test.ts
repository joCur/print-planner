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

function removeJob(cookie: string, id: string | undefined): Promise<Response> {
  if (id === undefined) {
    throw new Error("The test set up fewer jobs than it uses");
  }
  return Promise.resolve(app.request(`/api/jobs/${id}`, { method: "DELETE", headers: { cookie } }));
}

function printAgain(cookie: string, projectId: string): Promise<Response> {
  return Promise.resolve(
    app.request(`/api/projects/${projectId}/jobs`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ quantity: 1 }),
    }),
  );
}

async function queuedAgainId(cookie: string, projectId: string): Promise<string> {
  const response = await printAgain(cookie, projectId);
  expect(response.status).toBe(201);
  const [job] = z.array(jobSchema).parse(await response.json());
  if (job === undefined) {
    throw new Error("Queuing the project again created no job");
  }
  return job.id;
}

async function projectJobs(cookie: string, projectId: string) {
  const response = await app.request(`/api/projects/${projectId}`, { headers: { cookie } });
  expect(response.status).toBe(200);
  return projectDetailSchema.parse(await response.json()).jobs;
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

describe("setting a started job back to waiting", () => {
  it("queues it again at its place without a completion date", async () => {
    const cookie = await signedInUser();
    await queuedJobIds(cookie, "A");
    const [b] = await queuedJobIds(cookie, "B");
    await queuedJobIds(cookie, "C");
    await changedStatus(cookie, b, "in_progress");

    const back = await changedStatus(cookie, b, "queued");

    expect(back).toMatchObject({ id: b, status: "queued", completedAt: null });
    const queue = await list(cookie, "queue");
    expect(queue.map((job) => [job.project.title, job.status])).toEqual([
      ["A", "queued"],
      ["B", "queued"],
      ["C", "queued"],
    ]);
    expect((await changedStatus(cookie, b, "in_progress")).status).toBe("in_progress");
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

describe("sending a done job back to the queue", () => {
  it("takes it out of Printed and puts it at the end of the queue without a completion date", async () => {
    const cookie = await signedInUser();
    const [failed] = await queuedJobIds(cookie, "Failed print");
    await queuedJobIds(cookie, "B");
    await queuedJobIds(cookie, "C");
    await changedStatus(cookie, failed, "done");

    const back = await changedStatus(cookie, failed, "queued");

    expect(back).toMatchObject({ id: failed, status: "queued", completedAt: null });
    expect(await list(cookie, "printed")).toEqual([]);
    const queue = await list(cookie, "queue");
    expect(queue.map((job) => [job.project.title, job.status, job.completedAt])).toEqual([
      ["B", "queued", null],
      ["C", "queued", null],
      ["Failed print", "queued", null],
    ]);
  });

  it("refuses a queued job and leaves it as it was", async () => {
    const cookie = await signedInUser();
    const [job] = await queuedJobIds(cookie, "Desk organiser");
    const before = await list(cookie, "queue");

    expect((await changeStatus(cookie, job, "queued")).status).toBe(409);

    expect(await list(cookie, "queue")).toEqual(before);
  });
});

describe("printing a project again", () => {
  it("adds a queued job at the end and keeps the earlier done job in Printed", async () => {
    const cookie = await signedInUser();
    const [done] = await queuedJobIds(cookie, "Desk organiser");
    await queuedJobIds(cookie, "Cable clip");
    const { project } = await changedStatus(cookie, done, "done");

    const response = await printAgain(cookie, project.id);

    expect(response.status).toBe(201);
    const [again] = z.array(jobSchema).parse(await response.json());
    const queue = await list(cookie, "queue");
    expect(queue.map((job) => [job.id, job.project.title, job.status])).toEqual([
      [expect.any(String), "Cable clip", "queued"],
      [again?.id, "Desk organiser", "queued"],
    ]);
    expect((await list(cookie, "printed")).map((job) => [job.id, job.status])).toEqual([
      [done, "done"],
    ]);
  });
});

describe("removing a job from the queue", () => {
  it("keeps the order of the other jobs and returns a project without jobs to Ideas", async () => {
    const cookie = await signedInUser();
    await queuedJobIds(cookie, "A");
    const [b] = await queuedJobIds(cookie, "B");
    await queuedJobIds(cookie, "C");

    expect((await removeJob(cookie, b)).status).toBe(204);

    expect(titles(await list(cookie, "queue"))).toEqual(["A", "C"]);
    expect((await listIdeas(cookie)).map((idea) => idea.title)).toEqual(["B"]);
  });

  it("keeps a project out of Ideas while it still has other jobs", async () => {
    const cookie = await signedInUser();
    const [first, second] = await queuedJobIds(cookie, "Desk organiser", 2);
    await changedStatus(cookie, second, "done");

    expect((await removeJob(cookie, first)).status).toBe(204);

    expect(await list(cookie, "queue")).toEqual([]);
    expect(await listIdeas(cookie)).toEqual([]);
    expect(titles(await list(cookie, "printed"))).toEqual(["Desk organiser"]);
  });

  it("removes a job that is printing", async () => {
    const cookie = await signedInUser();
    const [job] = await queuedJobIds(cookie, "Desk organiser");
    await changedStatus(cookie, job, "in_progress");

    expect((await removeJob(cookie, job)).status).toBe(204);

    expect(await list(cookie, "queue")).toEqual([]);
  });

  it("refuses a done job and keeps it in Printed", async () => {
    const cookie = await signedInUser();
    const [job] = await queuedJobIds(cookie, "Desk organiser");
    await changedStatus(cookie, job, "done");

    expect((await removeJob(cookie, job)).status).toBe(409);

    expect((await list(cookie, "printed")).map((done) => done.id)).toEqual([job]);
  });
});

describe("a project's jobs", () => {
  it("come with their place in the user's own queue while open and their completion once done", async () => {
    const other = await signedInUser();
    await queuedJobIds(other, "Someone else's", 3);
    const cookie = await signedInUser();
    await queuedJobIds(cookie, "Cable clip");
    const [printing] = await queuedJobIds(cookie, "Desk organiser");
    const { project } = await changedStatus(cookie, printing, "in_progress");
    const [removed] = await queuedJobIds(cookie, "Lamp shade");
    const waiting = await queuedAgainId(cookie, project.id);
    const doneFirst = await queuedAgainId(cookie, project.id);
    const doneLast = await queuedAgainId(cookie, project.id);
    expect((await removeJob(cookie, removed)).status).toBe(204);
    await changedStatus(cookie, doneFirst, "done");
    await changedStatus(cookie, doneLast, "done");

    const jobs = await projectJobs(cookie, project.id);

    expect(jobs).toEqual([
      { id: printing, status: "in_progress", place: 2, completedAt: null, note: null },
      { id: waiting, status: "queued", place: 3, completedAt: null, note: null },
      { id: doneLast, status: "done", place: null, completedAt: expect.any(String), note: null },
      { id: doneFirst, status: "done", place: null, completedAt: expect.any(String), note: null },
    ]);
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

  it("cannot be set back to waiting once started", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const [job] = await queuedJobIds(owner, "Not yours");
    await changedStatus(owner, job, "in_progress");

    expect((await changeStatus(other, job, "queued")).status).toBe(404);

    expect((await list(owner, "queue")).map((queued) => queued.status)).toEqual(["in_progress"]);
  });

  it("cannot be sent back, printed again or removed", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const [done, queued] = await queuedJobIds(owner, "Not yours", 2);
    const { project } = await changedStatus(owner, done, "done");

    expect((await changeStatus(other, done, "queued")).status).toBe(404);
    expect((await printAgain(other, project.id)).status).toBe(404);
    expect((await removeJob(other, queued)).status).toBe(404);
    expect((await removeJob(other, done)).status).toBe(404);

    expect((await list(owner, "queue")).map((job) => job.id)).toEqual([queued]);
    expect((await list(owner, "printed")).map((job) => job.id)).toEqual([done]);
    expect(await list(other, "queue")).toEqual([]);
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
