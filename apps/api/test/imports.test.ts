import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { importPreviewSchema, projectSchema } from "@print-planner/contracts";
import { createDatabase } from "@print-planner/db";
import { runMigrations } from "@print-planner/db/migrate";
import { recordedCover } from "@print-planner/importers/fixtures";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { makerWorldStandIn, testServices } from "./services.ts";

const config = loadConfig(process.env);
const { db, close } = createDatabase(config.DATABASE_URL);
const makerWorld = makerWorldStandIn(config);
const app = createApp({
  db,
  registrationEnabled: true,
  ...testServices(config, makerWorld.fetch),
});

beforeAll(async () => {
  await runMigrations(db);
});

beforeEach(() => {
  makerWorld.requests.length = 0;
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

function post(cookie: string, path: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    }),
  );
}

async function preview(cookie: string, url: string) {
  const response = await post(cookie, "/api/imports/preview", { url });
  expect(response.status).toBe(200);
  return importPreviewSchema.parse(await response.json());
}

async function imported(cookie: string, url: string, profileId: string) {
  const response = await post(cookie, "/api/imports", { url, profileId });
  expect(response.status).toBe(201);
  return projectSchema.parse(await response.json());
}

async function storedFiles(): Promise<Set<string>> {
  const entries = await readdir(config.UPLOAD_DIR, { recursive: true, withFileTypes: true });
  return new Set(
    entries.filter((entry) => entry.isFile()).map((entry) => `${entry.parentPath}/${entry.name}`),
  );
}

const bookmarkUrl = "https://makerworld.com/en/models/1000016-stormlight-archive-bookmark";

describe("previewing a MakerWorld import", () => {
  it("lists the model's print profiles, each with the printer it is for", async () => {
    const cookie = await signedInUser();

    const model = await preview(cookie, bookmarkUrl);

    expect(model).toMatchObject({
      modelId: "1000016",
      title: "Stormlight archive - The Way of Kings Bookmark",
      selectedProfileId: null,
    });
    expect(model.profiles.map(({ id, printer }) => ({ id, printer }))).toEqual([
      { id: "977265", printer: "A1" },
      { id: "2979908", printer: "P1S" },
    ]);
  });

  it("preselects the profile the link names", async () => {
    const cookie = await signedInUser();

    const model = await preview(cookie, `${bookmarkUrl}#profileId-2979908`);

    expect(model.selectedProfileId).toBe("2979908");
  });

  it("preselects nothing when the named profile is not one of the model's", async () => {
    const cookie = await signedInUser();

    const model = await preview(cookie, `${bookmarkUrl}#profileId-123`);

    expect(model.selectedProfileId).toBeNull();
  });
});

describe("refusing links that are not MakerWorld model links", () => {
  it.each([
    ["another host", "https://evil.example/en/models/1000016-bookmark"],
    ["a look-alike host", "https://makerworld.com.evil.example/en/models/1000016"],
    ["a MakerWorld page that is no model", "https://makerworld.com/en/collections/1000016"],
    ["an internal address", "http://localhost:3000/models/1000016"],
  ])("refuses %s without any outgoing request", async (_name, url) => {
    const cookie = await signedInUser();

    const previewed = await post(cookie, "/api/imports/preview", { url });
    const importedResponse = await post(cookie, "/api/imports", { url, profileId: "977265" });

    expect(previewed.status).toBe(400);
    expect(await previewed.json()).toEqual({ error: "invalid_url" });
    expect(importedResponse.status).toBe(400);
    expect(await importedResponse.json()).toEqual({ error: "invalid_url" });
    expect(makerWorld.requests).toEqual([]);
  });
});

describe("importing a MakerWorld model", () => {
  it("creates a project in Ideas with the chosen profile's plates, filaments and time", async () => {
    const cookie = await signedInUser();
    const url = `${bookmarkUrl}#profileId-2979908`;

    const project = await imported(cookie, url, "2979908");

    expect(project).toMatchObject({
      title: "Stormlight archive - The Way of Kings Bookmark",
      notes: null,
      source: "makerworld",
      estimateOrigin: "makerworld",
      external: { modelId: "1000016", profileId: "2979908", url },
      plates: [
        { estimatedMinutes: 186, filamentGrams: 17 },
        { estimatedMinutes: 184, filamentGrams: 17 },
      ],
      filaments: [
        { type: "PLA", color: "#FFF144", grams: 20 },
        { type: "PLA", color: "#0078BF", grams: 7 },
        { type: "PLA", color: "#057748", grams: 7 },
      ],
      totalMinutes: 370,
      hasCover: true,
    });
    const ideas = await app.request("/api/ideas", { headers: { cookie } });
    const ideaIds = z
      .array(projectSchema)
      .parse(await ideas.json())
      .map(({ id }) => id);
    expect(ideaIds).toEqual([project.id]);
  });

  it("refuses a profile the model does not have and creates nothing", async () => {
    const cookie = await signedInUser();

    const response = await post(cookie, "/api/imports", { url: bookmarkUrl, profileId: "123" });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "profile_not_found" });
    const projects = await app.request("/api/projects", { headers: { cookie } });
    expect(await projects.json()).toEqual([]);
  });
});

describe("the cover of an imported project", () => {
  it("is served by the API from its own storage, and only to the project's owner", async () => {
    const owner = await signedInUser();
    const stranger = await signedInUser();
    const project = await imported(owner, bookmarkUrl, "977265");
    makerWorld.requests.length = 0;

    const response = await app.request(`/api/projects/${project.id}/cover`, {
      headers: { cookie: owner },
    });
    const forStranger = await app.request(`/api/projects/${project.id}/cover`, {
      headers: { cookie: stranger },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(recordedCover);
    expect(makerWorld.requests).toEqual([]);
    expect(forStranger.status).toBe(404);
  });

  it("is deleted with the project", async () => {
    const cookie = await signedInUser();
    const before = await storedFiles();
    const project = await imported(cookie, bookmarkUrl, "977265");
    const added = [...(await storedFiles())].filter((path) => !before.has(path));
    expect(added).toHaveLength(1);

    const deleted = await app.request(`/api/projects/${project.id}`, {
      method: "DELETE",
      headers: { cookie },
    });

    expect(deleted.status).toBe(204);
    const remaining = await storedFiles();
    expect(added.filter((path) => remaining.has(path))).toEqual([]);
  });
});
