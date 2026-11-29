import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { projectSchema } from "@print-planner/contracts";
import { createDatabase } from "@print-planner/db";
import { runMigrations } from "@print-planner/db/migrate";
import { recordedCover } from "@print-planner/importers/fixtures";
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

type App = ReturnType<typeof createApp>;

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

async function storedFiles(): Promise<Set<string>> {
  const entries = await readdir(config.UPLOAD_DIR, { recursive: true, withFileTypes: true });
  return new Set(
    entries.filter((entry) => entry.isFile()).map((entry) => `${entry.parentPath}/${entry.name}`),
  );
}

async function filesAddedSince(before: Set<string>): Promise<string[]> {
  return [...(await storedFiles())].filter((path) => !before.has(path));
}

async function manualProject(cookie: string): Promise<string> {
  const response = await app.request("/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ title: "Desk organiser" }),
  });
  expect(response.status).toBe(201);
  return projectSchema.parse(await response.json()).id;
}

async function importedProject(cookie: string): Promise<string> {
  const response = await app.request("/api/imports", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      url: "https://makerworld.com/en/models/1000016-stormlight-archive-bookmark",
      profileIds: ["977265"],
    }),
  });
  expect(response.status).toBe(201);
  const [project] = z.tuple([projectSchema]).parse(await response.json());
  return project.id;
}

const png = new Uint8Array(recordedCover);
// Only the start of a file says what it is; the rest is never decoded.
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array<number>(60).fill(7)]);

function putCover(cookie: string, id: string, bytes: Uint8Array<ArrayBuffer>, target: App = app) {
  const form = new FormData();
  form.append("image", new File([bytes], "photo"));
  return Promise.resolve(
    target.request(`/api/projects/${id}/cover`, { method: "PUT", headers: { cookie }, body: form }),
  );
}

function deleteCover(cookie: string, id: string) {
  return Promise.resolve(
    app.request(`/api/projects/${id}/cover`, { method: "DELETE", headers: { cookie } }),
  );
}

async function servedCover(cookie: string, id: string) {
  const response = await app.request(`/api/projects/${id}/cover`, { headers: { cookie } });
  return {
    status: response.status,
    type: response.headers.get("content-type"),
    bytes: new Uint8Array(await response.arrayBuffer()),
  };
}

describe("the image of a manual project", () => {
  it("is served to its owner, and replacing it serves the new image and deletes the old file", async () => {
    const cookie = await signedInUser();
    const id = await manualProject(cookie);
    const before = await storedFiles();

    const first = await putCover(cookie, id, png);
    expect(first.status).toBe(200);
    const firstCoverId = projectSchema.parse(await first.json()).coverId;
    expect(firstCoverId).not.toBeNull();
    expect(await servedCover(cookie, id)).toEqual({ status: 200, type: "image/png", bytes: png });

    const second = await putCover(cookie, id, jpeg);

    expect(second.status).toBe(200);
    const secondCoverId = projectSchema.parse(await second.json()).coverId;
    expect(secondCoverId).not.toBeNull();
    expect(secondCoverId).not.toBe(firstCoverId);
    expect(await servedCover(cookie, id)).toEqual({ status: 200, type: "image/jpeg", bytes: jpeg });
    expect(await filesAddedSince(before)).toHaveLength(1);
  });

  it("is removed together with its file", async () => {
    const cookie = await signedInUser();
    const id = await manualProject(cookie);
    const before = await storedFiles();
    expect((await putCover(cookie, id, png)).status).toBe(200);

    const removed = await deleteCover(cookie, id);

    expect(removed.status).toBe(204);
    const project = await app.request(`/api/projects/${id}`, { headers: { cookie } });
    expect(projectSchema.parse(await project.json()).coverId).toBeNull();
    expect((await servedCover(cookie, id)).status).toBe(404);
    expect(await filesAddedSince(before)).toEqual([]);
  });

  // The limit here is 1 KB. A body far over it is cut off while it arrives; one just over it is
  // refused once read.
  const limited = createApp({
    db,
    registrationEnabled: true,
    ...testServices(config),
    uploadMaxBytes: 1024,
  });
  it.each([
    {
      name: "a file that is not a JPEG, PNG or WebP",
      bytes: new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"),
      target: app,
      status: 415,
      error: "unsupported_type",
    },
    {
      name: "a file just over the upload limit",
      bytes: new Uint8Array([...jpeg, ...new Array<number>(1024).fill(7)]),
      target: limited,
      status: 413,
      error: "too_large",
    },
    {
      name: "a file far over the upload limit",
      bytes: new Uint8Array([...jpeg, ...new Array<number>(200 * 1024).fill(7)]),
      target: limited,
      status: 413,
      error: "too_large",
    },
  ])("refuses $name and keeps the image it had", async ({ bytes, target, status, error }) => {
    const cookie = await signedInUser();
    const id = await manualProject(cookie);
    expect((await putCover(cookie, id, png)).status).toBe(200);
    const before = await storedFiles();

    const refused = await putCover(cookie, id, bytes, target);

    expect(refused.status).toBe(status);
    expect(await refused.json()).toEqual({ error });
    expect(await servedCover(cookie, id)).toEqual({ status: 200, type: "image/png", bytes: png });
    expect(await filesAddedSince(before)).toEqual([]);
  });

  it("of another user can be neither replaced, removed nor seen", async () => {
    const owner = await signedInUser();
    const stranger = await signedInUser();
    const id = await manualProject(owner);
    expect((await putCover(owner, id, png)).status).toBe(200);
    const before = await storedFiles();

    const replaced = await putCover(stranger, id, jpeg);
    const removed = await deleteCover(stranger, id);
    const seen = await servedCover(stranger, id);

    expect(replaced.status).toBe(404);
    expect(removed.status).toBe(404);
    expect(seen.status).toBe(404);
    expect(await servedCover(owner, id)).toEqual({ status: 200, type: "image/png", bytes: png });
    expect(await filesAddedSince(before)).toEqual([]);
  });

  it("is deleted with the project", async () => {
    const cookie = await signedInUser();
    const id = await manualProject(cookie);
    const before = await storedFiles();
    expect((await putCover(cookie, id, png)).status).toBe(200);

    const deleted = await app.request(`/api/projects/${id}`, {
      method: "DELETE",
      headers: { cookie },
    });

    expect(deleted.status).toBe(204);
    expect(await filesAddedSince(before)).toEqual([]);
  });
});

describe("the image of an imported project", () => {
  it("can be neither replaced nor removed, and stays the one from MakerWorld", async () => {
    const cookie = await signedInUser();
    const id = await importedProject(cookie);
    const before = await storedFiles();

    const replaced = await putCover(cookie, id, jpeg);
    const removed = await deleteCover(cookie, id);

    expect(replaced.status).toBe(409);
    expect(await replaced.json()).toEqual({ error: "imported_project" });
    expect(removed.status).toBe(409);
    expect(await removed.json()).toEqual({ error: "imported_project" });
    expect((await servedCover(cookie, id)).bytes).toEqual(recordedCover);
    expect(await filesAddedSince(before)).toEqual([]);
  });
});
