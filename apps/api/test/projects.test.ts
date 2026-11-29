import { randomUUID } from "node:crypto";
import { projectSchema } from "@print-planner/contracts";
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

function createProject(cookie: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    app.request("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    }),
  );
}

async function listProjects(cookie: string) {
  const response = await app.request("/api/projects", { headers: { cookie } });
  expect(response.status).toBe(200);
  return z.array(projectSchema).parse(await response.json());
}

async function getProject(cookie: string, id: string) {
  return app.request(`/api/projects/${id}`, { headers: { cookie } });
}

describe("creating a manual project", () => {
  it("lists a project created with only a title among the user's projects, as manual", async () => {
    const cookie = await signedInUser();

    const response = await createProject(cookie, { title: "Cable clip" });

    expect(response.status).toBe(201);
    const created = projectSchema.parse(await response.json());
    const projects = await listProjects(cookie);
    expect(projects.map(({ id }) => id)).toEqual([created.id]);
    expect(projects[0]).toMatchObject({ title: "Cable clip", source: "manual" });
  });

  it("keeps plates in the given order and totals their estimated time", async () => {
    const cookie = await signedInUser();
    const plates = [
      { estimatedMinutes: 95, filamentGrams: 41.5 },
      { estimatedMinutes: 20, filamentGrams: 8.3 },
      { estimatedMinutes: 260, filamentGrams: 120 },
    ];
    const filaments = [
      { type: "PLA", color: "#ffd60a", grams: 130 },
      { type: "PETG", color: "#1e1f23", grams: 39.5 },
    ];

    const response = await createProject(cookie, { title: "Desk organiser", plates, filaments });
    const { id } = projectSchema.parse(await response.json());
    const fetched = projectSchema.parse(await (await getProject(cookie, id)).json());

    expect(fetched).toMatchObject({
      plates,
      filaments,
      totalMinutes: 375,
      estimateOrigin: "manual",
    });
  });

  it.each([
    { name: "no title", body: {} },
    { name: "an empty title", body: { title: "" } },
    { name: "a title of only spaces", body: { title: "   " } },
    {
      name: "no title but plates",
      body: { plates: [{ estimatedMinutes: 30, filamentGrams: 12 }] },
    },
  ])("refuses a project with $name and saves nothing", async ({ body }) => {
    const cookie = await signedInUser();

    const response = await createProject(cookie, body);

    expect(response.status).toBe(400);
    expect(await listProjects(cookie)).toEqual([]);
  });
});

describe("projects of another user", () => {
  it("are neither listed nor readable by id", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const response = await createProject(owner, { title: "Not yours" });
    const { id } = projectSchema.parse(await response.json());

    expect(await listProjects(other)).toEqual([]);
    expect((await getProject(other, id)).status).toBe(404);
  });

  it("answers 404, not a server error, for an id that is not a project id", async () => {
    const cookie = await signedInUser();

    expect((await getProject(cookie, "not-a-uuid")).status).toBe(404);
  });
});
