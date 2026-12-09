import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import {
  collectionSchema,
  importPreviewSchema,
  jobSchema,
  projectSchema,
} from "@print-planner/contracts";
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

async function importedAll(cookie: string, url: string, profileIds: string[]) {
  const response = await post(cookie, "/api/imports", { url, profileIds });
  expect(response.status).toBe(201);
  return z.array(projectSchema).parse(await response.json());
}

async function imported(cookie: string, url: string, profileId: string) {
  const [project] = z.tuple([projectSchema]).parse(await importedAll(cookie, url, [profileId]));
  return project;
}

async function storedFiles(): Promise<Set<string>> {
  const entries = await readdir(config.UPLOAD_DIR, { recursive: true, withFileTypes: true });
  return new Set(
    entries.filter((entry) => entry.isFile()).map((entry) => `${entry.parentPath}/${entry.name}`),
  );
}

const bookmarkUrl = "https://makerworld.com/en/models/1000016-stormlight-archive-bookmark";
const keychainUrl = "https://makerworld.com/en/models/1000010-i-love-malta-keychain";

describe("previewing a MakerWorld import", () => {
  it("lists the model's print profiles, each with the printers it fits", async () => {
    const cookie = await signedInUser();

    const model = await preview(cookie, bookmarkUrl);

    expect(model).toMatchObject({
      modelId: "1000016",
      title: "Stormlight archive - The Way of Kings Bookmark",
      selectedProfileId: null,
    });
    expect(model.profiles.map(({ id, printers }) => ({ id, printers }))).toEqual([
      { id: "977265", printers: expect.arrayContaining(["A1", "P1S"]) },
      { id: "2979908", printers: expect.arrayContaining(["A1", "P1S"]) },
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
    const importedResponse = await post(cookie, "/api/imports", { url, profileIds: ["977265"] });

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
      link: url,
      external: { modelId: "1000016", profileId: "2979908" },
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
      coverId: expect.any(String),
    });
    const ideas = await app.request("/api/ideas", { headers: { cookie } });
    const ideaIds = z
      .array(projectSchema)
      .parse(await ideas.json())
      .map(({ id }) => id);
    expect(ideaIds).toEqual([project.id]);
  });

  it("creates a project for each chosen profile, with its own data and cover, named after it", async () => {
    const cookie = await signedInUser();
    const before = await storedFiles();

    const projects = await importedAll(cookie, keychainUrl, ["977256", "977266"]);

    expect(projects).toMatchObject([
      {
        title: "I Love Malta Keychain – AMS Version (Multicolor)",
        external: { modelId: "1000010", profileId: "977256" },
        plates: [{ estimatedMinutes: 40, filamentGrams: 11 }],
        filaments: [
          { type: "PLA", color: "#FFFFFF", grams: 9 },
          { type: "PLA", color: "#000000", grams: 1 },
          { type: "PLA", color: "#131313", grams: 1 },
        ],
        totalMinutes: 40,
      },
      {
        title: "I Love Malta Keychain – Pause Version",
        external: { modelId: "1000010", profileId: "977266" },
        plates: [{ estimatedMinutes: 32, filamentGrams: 8 }],
        filaments: [{ type: "PLA", color: "#FFFFFF", grams: 8 }],
        totalMinutes: 32,
      },
    ]);
    const [first, second] = projects;
    expect(first?.coverId).not.toBe(second?.coverId);
    const added = [...(await storedFiles())].filter((path) => !before.has(path));
    expect(added).toHaveLength(2);
    const ideas = await app.request("/api/ideas", { headers: { cookie } });
    const ideaIds = z
      .array(projectSchema)
      .parse(await ideas.json())
      .map(({ id }) => id);
    expect(ideaIds.toSorted()).toEqual(projects.map(({ id }) => id).toSorted());
  });

  it.each([
    { name: "another link", link: "https://www.printables.com/model/1-desk-organizer" },
    { name: "no link", link: null },
  ])("keeps the MakerWorld page as its link when it is edited with $name", async ({ link }) => {
    const cookie = await signedInUser();
    const project = await imported(cookie, bookmarkUrl, "977265");

    const response = await app.request(`/api/projects/${project.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ title: "Bookmark", link }),
    });

    expect(response.status).toBe(200);
    expect(projectSchema.parse(await response.json())).toMatchObject({
      title: "Bookmark",
      link: bookmarkUrl,
    });
  });

  it("refuses a profile the model does not have and creates nothing", async () => {
    const cookie = await signedInUser();

    const response = await post(cookie, "/api/imports", { url: bookmarkUrl, profileIds: ["123"] });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "profile_not_found" });
    const projects = await app.request("/api/projects", { headers: { cookie } });
    expect(await projects.json()).toEqual([]);
  });

  it("refuses a profile the model does not have next to one it has, and creates nothing", async () => {
    const cookie = await signedInUser();
    const before = await storedFiles();

    const response = await post(cookie, "/api/imports", {
      url: bookmarkUrl,
      profileIds: ["977265", "123"],
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "profile_not_found" });
    const projects = await app.request("/api/projects", { headers: { cookie } });
    expect(await projects.json()).toEqual([]);
    expect(await storedFiles()).toEqual(before);
  });

  it.each([
    ["no profile", []],
    ["the same profile twice", ["977265", "977265"]],
  ])("refuses a request with %s and creates nothing", async (_name, profileIds) => {
    const cookie = await signedInUser();

    const response = await post(cookie, "/api/imports", { url: bookmarkUrl, profileIds });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "validation_failed" });
    const projects = await app.request("/api/projects", { headers: { cookie } });
    expect(await projects.json()).toEqual([]);
  });
});

async function projectCount(cookie: string): Promise<number> {
  const response = await app.request("/api/projects", { headers: { cookie } });
  return z.array(projectSchema).parse(await response.json()).length;
}

async function queueJobs(cookie: string) {
  const response = await app.request("/api/queue", { headers: { cookie } });
  return z.array(jobSchema).parse(await response.json());
}

describe("importing a model the user already has", () => {
  it("says so in the preview, before anything is created", async () => {
    const cookie = await signedInUser();
    const existing = await imported(cookie, bookmarkUrl, "977265");

    const model = await preview(cookie, `${bookmarkUrl}#profileId-2979908`);

    expect(model.existing).toEqual({ title: existing.title, place: { view: "ideas" } });
    expect(await projectCount(cookie)).toBe(1);
  });

  it("tells where in the queue the existing project waits", async () => {
    const cookie = await signedInUser();
    const manual = await post(cookie, "/api/projects", {
      title: "Cable clip",
      notes: null,
      plates: [],
      filaments: [],
    });
    expect(manual.status).toBe(201);
    const { id: manualId } = projectSchema.parse(await manual.json());
    const existing = await imported(cookie, bookmarkUrl, "977265");
    for (const id of [manualId, existing.id]) {
      expect((await post(cookie, `/api/projects/${id}/jobs`, { quantity: 1 })).status).toBe(201);
    }

    const model = await preview(cookie, bookmarkUrl);

    expect(model.existing?.place).toEqual({ view: "queue", position: 2 });
  });

  it("tells when the existing project has been printed", async () => {
    const cookie = await signedInUser();
    const existing = await imported(cookie, bookmarkUrl, "977265");
    expect((await post(cookie, `/api/projects/${existing.id}/jobs`, { quantity: 1 })).status).toBe(
      201,
    );
    const [job] = await queueJobs(cookie);
    const done = await app.request(`/api/jobs/${job?.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ status: "done" }),
    });
    expect(done.status).toBe(200);

    const model = await preview(cookie, bookmarkUrl);

    expect(model.existing?.place).toEqual({ view: "printed" });
  });

  it("creates a second project when the user adds it anyway", async () => {
    const cookie = await signedInUser();
    const first = await imported(cookie, bookmarkUrl, "977265");

    const second = await imported(cookie, bookmarkUrl, "977265");

    expect(second.id).not.toBe(first.id);
    expect(second.external?.modelId).toBe(first.external?.modelId);
    expect(await projectCount(cookie)).toBe(2);
  });

  it("gives no hint when only another user has the model", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    await imported(owner, bookmarkUrl, "977265");

    const model = await preview(other, bookmarkUrl);

    expect(model.existing).toBeNull();
  });
});

async function chooseImportDestination(cookie: string, importDestination: "ideas" | "queue") {
  const response = await app.request("/api/settings", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ language: null, importDestination }),
  });
  expect(response.status).toBe(200);
}

describe("the import destination", () => {
  it("queues the imported project once, at the end of the queue, when it is Queue", async () => {
    const cookie = await signedInUser();
    const manual = await post(cookie, "/api/projects", {
      title: "Cable clip",
      notes: null,
      plates: [],
      filaments: [],
    });
    expect(manual.status).toBe(201);
    const { id: manualId } = projectSchema.parse(await manual.json());
    expect((await post(cookie, `/api/projects/${manualId}/jobs`, { quantity: 1 })).status).toBe(
      201,
    );
    await chooseImportDestination(cookie, "queue");

    const project = await imported(cookie, bookmarkUrl, "977265");

    const queued = (await queueJobs(cookie)).map((job) => job.project.id);
    expect(queued).toEqual([manualId, project.id]);
    const ideas = await app.request("/api/ideas", { headers: { cookie } });
    expect(await ideas.json()).toEqual([]);
  });

  it("queues each project of one import once, in the order the model lists the profiles", async () => {
    const cookie = await signedInUser();
    await chooseImportDestination(cookie, "queue");

    const projects = await importedAll(cookie, keychainUrl, ["977394", "977256"]);

    const queued = (await queueJobs(cookie)).map((job) => job.project.external?.profileId);
    expect(queued).toEqual(["977256", "977394"]);
    expect(projects.map((project) => project.external?.profileId)).toEqual(["977256", "977394"]);
  });

  it("is one user's own: another user's imports still go to Ideas", async () => {
    const queuing = await signedInUser();
    const other = await signedInUser();
    await chooseImportDestination(queuing, "queue");

    const project = await imported(other, bookmarkUrl, "977265");

    expect(await queueJobs(other)).toEqual([]);
    const ideas = await app.request("/api/ideas", { headers: { cookie: other } });
    const ideaIds = z
      .array(projectSchema)
      .parse(await ideas.json())
      .map(({ id }) => id);
    expect(ideaIds).toEqual([project.id]);
  });
});

async function createdCollectionId(cookie: string, name: string): Promise<string> {
  const response = await post(cookie, "/api/collections", { name });
  expect(response.status).toBe(201);
  return collectionSchema.parse(await response.json()).id;
}

// Each idea's title with the name of the collection it is in, or null when it is in none.
async function ideaCollections(cookie: string) {
  const response = await app.request("/api/ideas", { headers: { cookie } });
  expect(response.status).toBe(200);
  return Object.fromEntries(
    z
      .array(projectSchema)
      .parse(await response.json())
      .map((idea) => [idea.title, idea.collection?.name ?? null]),
  );
}

describe("importing into a collection", () => {
  it("makes every chosen profile an idea in the collection", async () => {
    const cookie = await signedInUser();
    const keychains = await createdCollectionId(cookie, "Keychains");

    const response = await post(cookie, "/api/imports", {
      url: keychainUrl,
      profileIds: ["977256", "977394"],
      collectionId: keychains,
    });

    expect(response.status).toBe(201);
    const collections = z
      .array(projectSchema)
      .parse(await response.json())
      .map((project) => project.collection);
    expect(collections).toEqual([
      { id: keychains, name: "Keychains" },
      { id: keychains, name: "Keychains" },
    ]);
    expect(Object.values(await ideaCollections(cookie))).toEqual(["Keychains", "Keychains"]);
  });

  it("keeps the projects as ideas in the collection when the import destination is Queue", async () => {
    const cookie = await signedInUser();
    const bookmarks = await createdCollectionId(cookie, "Bookmarks");
    await chooseImportDestination(cookie, "queue");

    const response = await post(cookie, "/api/imports", {
      url: bookmarkUrl,
      profileIds: ["977265"],
      collectionId: bookmarks,
    });

    expect(response.status).toBe(201);
    expect(await queueJobs(cookie)).toEqual([]);
    expect(await ideaCollections(cookie)).toEqual({
      "Stormlight archive - The Way of Kings Bookmark": "Bookmarks",
    });
  });

  it.each([
    {
      name: "another user's collection",
      collection: async () => createdCollectionId(await signedInUser(), "Bookmarks"),
    },
    {
      name: "a deleted collection",
      collection: async (cookie: string) => {
        const id = await createdCollectionId(cookie, "Bookmarks");
        const deleted = await app.request(`/api/collections/${id}`, {
          method: "DELETE",
          headers: { cookie },
        });
        expect(deleted.status).toBe(204);
        return id;
      },
    },
  ])("refuses $name and creates nothing, not even a stored cover", async ({ collection }) => {
    const cookie = await signedInUser();
    const collectionId = await collection(cookie);
    const filesBefore = await storedFiles();

    const response = await post(cookie, "/api/imports", {
      url: bookmarkUrl,
      profileIds: ["977265"],
      collectionId,
    });

    expect(response.status).toBe(404);
    expect(await ideaCollections(cookie)).toEqual({});
    expect(await storedFiles()).toEqual(filesBefore);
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

// An app of its own, so its cache and rate limits start empty, answered by the given MakerWorld
// and reading the given clock.
function appWith(fetch: typeof globalThis.fetch, now: () => number = Date.now) {
  return createApp({ db, registrationEnabled: true, ...testServices(config, fetch, now) });
}

function postTo(target: ReturnType<typeof appWith>, cookie: string, path: string, body: unknown) {
  return Promise.resolve(
    target.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    }),
  );
}

describe("a MakerWorld that fails", () => {
  it.each([
    ["answers with a server error", () => Response.json({ error: "internal" }, { status: 500 })],
    ["answers with a shape the mapping cannot read", () => Response.json({ id: "not a number" })],
    ["answers with something that is not JSON", () => new Response("<html>challenge</html>")],
    [
      "cannot be reached",
      () => {
        throw new TypeError("fetch failed");
      },
    ],
  ])("reports a failed import when it %s, and creates nothing", async (_name, answer) => {
    const failing = appWith(async () => answer());
    const cookie = await signedInUser();

    const previewed = await postTo(failing, cookie, "/api/imports/preview", { url: bookmarkUrl });
    const importedResponse = await postTo(failing, cookie, "/api/imports", {
      url: bookmarkUrl,
      profileIds: ["977265"],
    });

    expect(previewed.status).toBe(502);
    expect(await previewed.json()).toEqual({ error: "import_failed" });
    expect(importedResponse.status).toBe(502);
    expect(await importedResponse.json()).toEqual({ error: "import_failed" });
    const projects = await app.request("/api/projects", { headers: { cookie } });
    expect(await projects.json()).toEqual([]);
  });
});

describe("a model fetched within the last hour", () => {
  it("is not requested from MakerWorld again, until the hour is over", async () => {
    const standIn = makerWorldStandIn(config);
    let clock = Date.parse("2026-11-29T10:00:00Z");
    const cached = appWith(standIn.fetch, () => clock);
    const first = await signedInUser();
    const second = await signedInUser();
    const designRequests = () =>
      standIn.requests.filter((url) => url.pathname.startsWith("/v1/design-service/")).length;

    expect((await postTo(cached, first, "/api/imports/preview", { url: bookmarkUrl })).status).toBe(
      200,
    );
    expect(
      (await postTo(cached, first, "/api/imports", { url: bookmarkUrl, profileIds: ["977265"] }))
        .status,
    ).toBe(201);
    expect(designRequests()).toBe(1);
    const afterFirstImport = standIn.requests.length;

    clock += 59 * 60 * 1000;
    const again = await postTo(cached, second, "/api/imports", {
      url: bookmarkUrl,
      profileIds: ["977265"],
    });
    expect(again.status).toBe(201);
    expect(standIn.requests).toHaveLength(afterFirstImport);

    clock += 60 * 1000;
    await postTo(cached, second, "/api/imports/preview", { url: bookmarkUrl });
    expect(designRequests()).toBe(2);
  });
});

describe("the import rate limit", () => {
  it("refuses a user's 21st import within 10 minutes with 429, and leaves other users alone", async () => {
    let clock = Date.parse("2026-11-29T10:00:00Z");
    const limited = appWith(makerWorldStandIn(config).fetch, () => clock);
    const busy = await signedInUser();
    const other = await signedInUser();

    for (let started = 0; started < 20; started += 1) {
      const response = await postTo(limited, busy, "/api/imports/preview", { url: bookmarkUrl });
      expect(response.status).toBe(200);
      clock += 1000;
    }
    const refused = await postTo(limited, busy, "/api/imports/preview", { url: bookmarkUrl });
    const forOther = await postTo(limited, other, "/api/imports/preview", { url: bookmarkUrl });

    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "rate_limited" });
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(forOther.status).toBe(200);

    // The first of the 20 imports was 20 seconds ago; once it is 10 minutes old, one more fits.
    clock += 10 * 60 * 1000 - 20 * 1000;
    const later = await postTo(limited, busy, "/api/imports/preview", { url: bookmarkUrl });
    expect(later.status).toBe(200);
  });

  it("counts an import of several profiles once", async () => {
    const limited = appWith(makerWorldStandIn(config).fetch);
    const cookie = await signedInUser();
    const request = { url: bookmarkUrl, profileIds: ["977265", "2979908"] };

    for (let confirmed = 0; confirmed < 20; confirmed += 1) {
      const response = await postTo(limited, cookie, "/api/imports", request);
      expect(response.status).toBe(201);
    }
    const refused = await postTo(limited, cookie, "/api/imports", request);

    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "rate_limited" });
    expect(await projectCount(cookie)).toBe(40);
  });
});
