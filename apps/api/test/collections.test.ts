import { randomUUID } from "node:crypto";
import { collectionSchema, jobSchema, projectSchema } from "@print-planner/contracts";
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

function send(cookie: string, method: string, path: string, body?: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method,
      headers: { "content-type": "application/json", cookie },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

function createCollection(cookie: string, name: string) {
  return send(cookie, "POST", "/api/collections", { name });
}

async function createdCollectionId(cookie: string, name: string): Promise<string> {
  const response = await createCollection(cookie, name);
  expect(response.status).toBe(201);
  return collectionSchema.parse(await response.json()).id;
}

function renameCollection(cookie: string, id: string, name: string) {
  return send(cookie, "PUT", `/api/collections/${id}`, { name });
}

function deleteCollection(cookie: string, id: string) {
  return send(cookie, "DELETE", `/api/collections/${id}`);
}

function moveIntoCollection(cookie: string, id: string, projectIds: string[]) {
  return send(cookie, "POST", `/api/collections/${id}/projects`, { projectIds });
}

function takeOutOfCollection(cookie: string, id: string, projectId: string) {
  return send(cookie, "DELETE", `/api/collections/${id}/projects/${projectId}`);
}

async function listCollections(cookie: string) {
  const response = await send(cookie, "GET", "/api/collections");
  expect(response.status).toBe(200);
  return z.array(collectionSchema).parse(await response.json());
}

async function listIdeas(cookie: string) {
  const response = await send(cookie, "GET", "/api/ideas");
  expect(response.status).toBe(200);
  return z.array(projectSchema).parse(await response.json());
}

async function createdProjectId(cookie: string, title: string): Promise<string> {
  const response = await send(cookie, "POST", "/api/projects", { title });
  expect(response.status).toBe(201);
  return projectSchema.parse(await response.json()).id;
}

// Each idea's title with the name of the collection it is in, or null when it is in none.
async function ideaCollections(cookie: string) {
  return Object.fromEntries(
    (await listIdeas(cookie)).map((idea) => [idea.title, idea.collection?.name ?? null]),
  );
}

describe("creating a collection", () => {
  it("lists the collection by its name, with no ideas in it", async () => {
    const cookie = await signedInUser();
    await createdProjectId(cookie, "Cable clip");

    const response = await createCollection(cookie, "  Figures to paint ");

    expect(response.status).toBe(201);
    const created = collectionSchema.parse(await response.json());
    expect(await listCollections(cookie)).toEqual([{ id: created.id, name: "Figures to paint" }]);
    expect(await ideaCollections(cookie)).toEqual({ "Cable clip": null });
  });
});

describe("a name another collection of the user already has", () => {
  it("is refused when creating, whatever its letter case and surrounding spaces", async () => {
    const cookie = await signedInUser();
    const id = await createdCollectionId(cookie, "Figures");

    const response = await createCollection(cookie, " figures ");

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "name_taken" });
    expect(await listCollections(cookie)).toEqual([{ id, name: "Figures" }]);
  });

  it("is refused when renaming, and the collection keeps its name", async () => {
    const cookie = await signedInUser();
    const figures = await createdCollectionId(cookie, "Figures");
    const gifts = await createdCollectionId(cookie, "Gifts");

    const response = await renameCollection(cookie, gifts, " FIGURES ");

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "name_taken" });
    expect(await listCollections(cookie)).toEqual([
      { id: figures, name: "Figures" },
      { id: gifts, name: "Gifts" },
    ]);
  });

  it("is free when only another user has it", async () => {
    const other = await signedInUser();
    await createdCollectionId(other, "Figures");
    const cookie = await signedInUser();

    expect((await createCollection(cookie, "Figures")).status).toBe(201);
  });
});

describe("moving ideas into a collection", () => {
  it("puts the chosen ideas in the collection and leaves the others loose", async () => {
    const cookie = await signedInUser();
    const figures = await createdCollectionId(cookie, "Figures");
    const dragon = await createdProjectId(cookie, "Dragon");
    const knight = await createdProjectId(cookie, "Knight");
    await createdProjectId(cookie, "Cable clip");

    const response = await moveIntoCollection(cookie, figures, [dragon, knight]);

    expect(response.status).toBe(204);
    expect(await ideaCollections(cookie)).toEqual({
      Dragon: "Figures",
      Knight: "Figures",
      "Cable clip": null,
    });
  });

  it("takes an idea out of the collection it was in when it moves to another", async () => {
    const cookie = await signedInUser();
    const figures = await createdCollectionId(cookie, "Figures");
    const gifts = await createdCollectionId(cookie, "Gifts");
    const dragon = await createdProjectId(cookie, "Dragon");
    await moveIntoCollection(cookie, figures, [dragon]);

    const response = await moveIntoCollection(cookie, gifts, [dragon]);

    expect(response.status).toBe(204);
    expect(await ideaCollections(cookie)).toEqual({ Dragon: "Gifts" });
  });

  it("makes an idea loose again when it is taken out of its collection", async () => {
    const cookie = await signedInUser();
    const figures = await createdCollectionId(cookie, "Figures");
    const dragon = await createdProjectId(cookie, "Dragon");
    await moveIntoCollection(cookie, figures, [dragon]);

    const response = await takeOutOfCollection(cookie, figures, dragon);

    expect(response.status).toBe(204);
    expect(await ideaCollections(cookie)).toEqual({ Dragon: null });
  });
});

describe("adding a project straight into a collection", () => {
  it("creates the project as an idea in the collection, not as a loose idea", async () => {
    const cookie = await signedInUser();
    const figures = await createdCollectionId(cookie, "Figures");
    await createdProjectId(cookie, "Cable clip");

    const response = await send(cookie, "POST", "/api/projects", {
      title: "Dragon",
      collectionId: figures,
    });

    expect(response.status).toBe(201);
    expect(projectSchema.parse(await response.json()).collection).toEqual({
      id: figures,
      name: "Figures",
    });
    expect(await ideaCollections(cookie)).toEqual({ Dragon: "Figures", "Cable clip": null });
  });

  it.each([
    {
      name: "another user's collection",
      collection: async () => createdCollectionId(await signedInUser(), "Figures"),
    },
    {
      name: "a deleted collection",
      collection: async (cookie: string) => {
        const id = await createdCollectionId(cookie, "Figures");
        expect((await deleteCollection(cookie, id)).status).toBe(204);
        return id;
      },
    },
  ])("refuses $name and creates nothing", async ({ collection }) => {
    const cookie = await signedInUser();
    const collectionId = await collection(cookie);

    const response = await send(cookie, "POST", "/api/projects", { title: "Dragon", collectionId });

    expect(response.status).toBe(404);
    expect(await ideaCollections(cookie)).toEqual({});
  });
});

describe("a project in a collection", () => {
  it("is back in its collection once its last job is removed from the queue", async () => {
    const cookie = await signedInUser();
    const figures = await createdCollectionId(cookie, "Figures");
    const dragon = await createdProjectId(cookie, "Dragon");
    await moveIntoCollection(cookie, figures, [dragon]);
    const queued = await send(cookie, "POST", `/api/projects/${dragon}/jobs`, { quantity: 1 });
    const [job] = z.array(jobSchema).parse(await queued.json());
    if (!job) {
      throw new Error("Queuing returned no job");
    }
    expect(await ideaCollections(cookie)).toEqual({});

    const removed = await send(cookie, "DELETE", `/api/jobs/${job.id}`);

    expect(removed.status).toBe(204);
    expect(await ideaCollections(cookie)).toEqual({ Dragon: "Figures" });
  });
});

describe("renaming a collection", () => {
  it("shows the new name on the collection and on its ideas", async () => {
    const cookie = await signedInUser();
    const figures = await createdCollectionId(cookie, "Figures");
    const dragon = await createdProjectId(cookie, "Dragon");
    await moveIntoCollection(cookie, figures, [dragon]);

    const response = await renameCollection(cookie, figures, "Figures to paint");

    expect(response.status).toBe(200);
    expect(collectionSchema.parse(await response.json())).toEqual({
      id: figures,
      name: "Figures to paint",
    });
    expect(await listCollections(cookie)).toEqual([{ id: figures, name: "Figures to paint" }]);
    expect(await ideaCollections(cookie)).toEqual({ Dragon: "Figures to paint" });
  });
});

describe("deleting a collection", () => {
  it("removes the collection and keeps its ideas as loose ideas", async () => {
    const cookie = await signedInUser();
    const figures = await createdCollectionId(cookie, "Figures");
    const dragon = await createdProjectId(cookie, "Dragon");
    const knight = await createdProjectId(cookie, "Knight");
    await moveIntoCollection(cookie, figures, [dragon, knight]);

    const response = await deleteCollection(cookie, figures);

    expect(response.status).toBe(204);
    expect(await listCollections(cookie)).toEqual([]);
    expect(await ideaCollections(cookie)).toEqual({ Dragon: null, Knight: null });
  });
});

describe("collections and projects of another user", () => {
  it("are not listed, and the other user's collection can be neither renamed nor deleted", async () => {
    const owner = await signedInUser();
    const figures = await createdCollectionId(owner, "Figures");
    const other = await signedInUser();

    expect(await listCollections(other)).toEqual([]);
    expect((await renameCollection(other, figures, "Taken over")).status).toBe(404);
    expect((await deleteCollection(other, figures)).status).toBe(404);
    expect(await listCollections(owner)).toEqual([{ id: figures, name: "Figures" }]);
  });

  it("cannot be put together: no project moves into another user's collection, and no other user's project moves at all", async () => {
    const owner = await signedInUser();
    const ownersCollection = await createdCollectionId(owner, "Figures");
    const ownersProject = await createdProjectId(owner, "Dragon");
    const other = await signedInUser();
    const othersCollection = await createdCollectionId(other, "Mine");
    const othersProject = await createdProjectId(other, "Knight");

    expect((await moveIntoCollection(other, ownersCollection, [othersProject])).status).toBe(404);
    expect((await moveIntoCollection(other, othersCollection, [ownersProject])).status).toBe(404);
    expect(
      (await moveIntoCollection(other, othersCollection, [othersProject, ownersProject])).status,
    ).toBe(404);
    expect(await ideaCollections(owner)).toEqual({ Dragon: null });
    expect(await ideaCollections(other)).toEqual({ Knight: null });
  });

  it("cannot take a project out of another user's collection", async () => {
    const owner = await signedInUser();
    const figures = await createdCollectionId(owner, "Figures");
    const dragon = await createdProjectId(owner, "Dragon");
    await moveIntoCollection(owner, figures, [dragon]);
    const other = await signedInUser();

    expect((await takeOutOfCollection(other, figures, dragon)).status).toBe(404);
    expect(await ideaCollections(owner)).toEqual({ Dragon: "Figures" });
  });

  it.each([
    { name: "renaming", request: (cookie: string) => renameCollection(cookie, "x", "Figures") },
    { name: "deleting", request: (cookie: string) => deleteCollection(cookie, "x") },
    {
      name: "moving into",
      request: (cookie: string) => moveIntoCollection(cookie, "x", [randomUUID()]),
    },
    {
      name: "taking out of",
      request: (cookie: string) => takeOutOfCollection(cookie, "x", "y"),
    },
  ])(
    "answers 404, not a server error, when $name an id that is not a collection id",
    async ({ request }) => {
      const cookie = await signedInUser();

      expect((await request(cookie)).status).toBe(404);
    },
  );
});
