import { randomUUID } from "node:crypto";
import { projectSchema } from "@print-planner/contracts";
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

async function createdProjectId(cookie: string, body: unknown): Promise<string> {
  const response = await createProject(cookie, body);
  expect(response.status).toBe(201);
  return projectSchema.parse(await response.json()).id;
}

function updateProject(cookie: string, id: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(`/api/projects/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    }),
  );
}

function deleteProject(cookie: string, id: string): Promise<Response> {
  return Promise.resolve(
    app.request(`/api/projects/${id}`, { method: "DELETE", headers: { cookie } }),
  );
}

async function fetchedProject(cookie: string, id: string) {
  const response = await getProject(cookie, id);
  expect(response.status).toBe(200);
  return projectSchema.parse(await response.json());
}

const originalProject = {
  title: "Desk organiser",
  notes: "Print the drawers first.",
  plates: [
    { estimatedMinutes: 95, filamentGrams: 41.5 },
    { estimatedMinutes: 20, filamentGrams: 8.3 },
  ],
  filaments: [{ type: "PLA", color: "#ffd60a", grams: 49.8 }],
};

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
    {
      name: "an https link",
      link: "https://www.printables.com/model/1-desk-organizer",
      stored: "https://www.printables.com/model/1-desk-organizer",
    },
    {
      name: "an http link",
      link: "http://example.com/models/cable-clip",
      stored: "http://example.com/models/cable-clip",
    },
    { name: "an empty link", link: "  ", stored: null },
    { name: "no link", link: undefined, stored: null },
  ])("keeps $name as the project's link", async ({ link, stored }) => {
    const cookie = await signedInUser();

    const id = await createdProjectId(cookie, { title: "Cable clip", link });

    expect((await fetchedProject(cookie, id)).link).toBe(stored);
  });

  it.each([
    { name: "a script link", link: "javascript:alert(1)" },
    { name: "an ftp link", link: "ftp://example.com/cable-clip.3mf" },
    { name: "text that is no link", link: "the one from the forum" },
    { name: "an overlong link", link: `https://example.com/${"a".repeat(2000)}` },
  ])("refuses a project with $name and saves nothing", async ({ link }) => {
    const cookie = await signedInUser();

    const response = await createProject(cookie, { title: "Cable clip", link });

    expect(response.status).toBe(400);
    expect(await listProjects(cookie)).toEqual([]);
  });

  it("keeps a due date given with the project", async () => {
    const cookie = await signedInUser();

    const id = await createdProjectId(cookie, { title: "Cable clip", dueDate: "2026-12-04" });

    expect((await fetchedProject(cookie, id)).dueDate).toBe("2026-12-04");
  });

  it.each([
    { name: "a day that does not exist", dueDate: "2026-02-30" },
    { name: "a day in another format", dueDate: "04.12.2026" },
    { name: "a point in time", dueDate: "2026-12-04T18:00:00Z" },
  ])("refuses a project with $name as due date and saves nothing", async ({ dueDate }) => {
    const cookie = await signedInUser();

    const response = await createProject(cookie, { title: "Cable clip", dueDate });

    expect(response.status).toBe(400);
    expect(await listProjects(cookie)).toEqual([]);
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

describe("editing a project", () => {
  it("saves a changed title, notes, plates and filaments and shows them afterwards", async () => {
    const cookie = await signedInUser();
    const id = await createdProjectId(cookie, originalProject);
    const changed = {
      title: "Desk organiser, larger",
      notes: "Use the matte black.",
      plates: [
        { estimatedMinutes: 30, filamentGrams: 10 },
        { estimatedMinutes: 120, filamentGrams: 55.5 },
        { estimatedMinutes: 45, filamentGrams: 18 },
      ],
      filaments: [
        { type: "PETG", color: "#1e1f23", grams: 60 },
        { type: "PLA", color: "#ffffff", grams: 23.5 },
      ],
    };

    const response = await updateProject(cookie, id, changed);

    expect(response.status).toBe(200);
    expect(await fetchedProject(cookie, id)).toMatchObject({ ...changed, totalMinutes: 195 });
    expect((await listProjects(cookie)).map((project) => project.title)).toEqual([changed.title]);
  });

  it("removes notes, plates and filaments that were cleared", async () => {
    const cookie = await signedInUser();
    const id = await createdProjectId(cookie, originalProject);

    await updateProject(cookie, id, {
      title: "Desk organiser",
      notes: "",
      plates: [],
      filaments: [],
    });

    expect(await fetchedProject(cookie, id)).toMatchObject({
      notes: null,
      plates: [],
      filaments: [],
      totalMinutes: 0,
    });
  });

  it("changes and clears the link of a manual project", async () => {
    const cookie = await signedInUser();
    const id = await createdProjectId(cookie, {
      ...originalProject,
      link: "https://example.com/desk-organiser",
    });

    await updateProject(cookie, id, {
      ...originalProject,
      link: "https://example.com/desk-organiser-larger",
    });
    expect((await fetchedProject(cookie, id)).link).toBe(
      "https://example.com/desk-organiser-larger",
    );

    await updateProject(cookie, id, { ...originalProject, link: "" });
    expect((await fetchedProject(cookie, id)).link).toBeNull();
  });

  it("sets and clears the due date", async () => {
    const cookie = await signedInUser();
    const id = await createdProjectId(cookie, originalProject);
    expect((await fetchedProject(cookie, id)).dueDate).toBeNull();

    await updateProject(cookie, id, { ...originalProject, dueDate: "2026-12-04" });
    expect((await fetchedProject(cookie, id)).dueDate).toBe("2026-12-04");

    await updateProject(cookie, id, { ...originalProject, dueDate: null });
    expect((await fetchedProject(cookie, id)).dueDate).toBeNull();
  });

  it("refuses an empty title and leaves the project unchanged", async () => {
    const cookie = await signedInUser();
    const id = await createdProjectId(cookie, originalProject);

    const response = await updateProject(cookie, id, {
      ...originalProject,
      title: " ",
      plates: [],
    });

    expect(response.status).toBe(400);
    expect(await fetchedProject(cookie, id)).toMatchObject(originalProject);
  });
});

describe("deleting a project", () => {
  it("removes the project from the user's projects", async () => {
    const cookie = await signedInUser();
    const kept = await createdProjectId(cookie, { title: "Cable clip" });
    const id = await createdProjectId(cookie, originalProject);

    const response = await deleteProject(cookie, id);

    expect(response.status).toBe(204);
    expect((await getProject(cookie, id)).status).toBe(404);
    expect((await listProjects(cookie)).map((project) => project.id)).toEqual([kept]);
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

  it("cannot be edited and stay unchanged", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const id = await createdProjectId(owner, originalProject);

    const response = await updateProject(other, id, { title: "Taken over" });

    expect(response.status).toBe(404);
    expect(await fetchedProject(owner, id)).toMatchObject(originalProject);
  });

  it("cannot be deleted and stay in place", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const id = await createdProjectId(owner, originalProject);

    const response = await deleteProject(other, id);

    expect(response.status).toBe(404);
    expect(await fetchedProject(owner, id)).toMatchObject(originalProject);
  });

  it("answers 404, not a server error, for an id that is not a project id", async () => {
    const cookie = await signedInUser();

    expect((await getProject(cookie, "not-a-uuid")).status).toBe(404);
  });

  it.each([
    {
      name: "editing",
      send: (cookie: string) => updateProject(cookie, "not-a-uuid", { title: "Cable clip" }),
    },
    { name: "deleting", send: (cookie: string) => deleteProject(cookie, "not-a-uuid") },
  ])(
    "answers 404, not a server error, when $name an id that is not a project id",
    async ({ send }) => {
      const cookie = await signedInUser();

      expect((await send(cookie)).status).toBe(404);
    },
  );
});
