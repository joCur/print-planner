import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import {
  type Project,
  projectSchema,
  threemfAttachmentSchema,
  threemfLinkLifetimeMinutes,
  threemfLinkSchema,
} from "@print-planner/contracts";
import { createDatabase } from "@print-planner/db";
import { runMigrations } from "@print-planner/db/migrate";
import { type SampleFile, sampleFile } from "@print-planner/threemf/fixtures";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { makerWorldStandIn, testServices } from "./services.ts";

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

// Typed estimates, so a test can tell whether a file replaced them or left them alone.
async function manualProject(cookie: string): Promise<string> {
  const response = await app.request("/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      title: "Desk organiser",
      plates: [{ estimatedMinutes: 300, filamentGrams: 120 }],
      filaments: [{ type: "PETG", color: "#123456", grams: 120 }],
    }),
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

function attach(
  cookie: string,
  id: string,
  bytes: Uint8Array<ArrayBuffer>,
  name = "cube.gcode.3mf",
  target: App = app,
) {
  const form = new FormData();
  form.append("threemf", new File([bytes], name));
  return Promise.resolve(
    target.request(`/api/projects/${id}/threemf`, {
      method: "PUT",
      headers: { cookie },
      body: form,
    }),
  );
}

async function attached(cookie: string, id: string, sample: SampleFile) {
  const response = await attach(cookie, id, sampleFile(sample));
  expect(response.status).toBe(200);
  return threemfAttachmentSchema.parse(await response.json());
}

async function project(cookie: string, id: string): Promise<Project> {
  const response = await app.request(`/api/projects/${id}`, { headers: { cookie } });
  expect(response.status).toBe(200);
  return projectSchema.parse(await response.json());
}

// Only what a 3MF may change: the estimates and the attachment itself.
function estimatesOf({ plates, filaments, totalMinutes, estimateOrigin, threemf }: Project) {
  return { plates, filaments, totalMinutes, estimateOrigin, threemf };
}

async function download(cookie: string, id: string) {
  const response = await app.request(`/api/projects/${id}/threemf`, { headers: { cookie } });
  return {
    status: response.status,
    disposition: response.headers.get("content-disposition"),
    bytes: new Uint8Array(await response.arrayBuffer()),
  };
}

describe("attaching a 3MF", () => {
  it.each([
    { kind: "manual", create: manualProject },
    { kind: "imported", create: importedProject },
  ])(
    "with slice data replaces the plates, filaments and totals of a $kind project without keeping the file",
    async ({ create }) => {
      const cookie = await signedInUser();
      const id = await create(cookie);
      const before = await storedFiles();

      const response = await attach(cookie, id, sampleFile("slicedMultiPlate"), "cubes.gcode.3mf");

      expect(response.status).toBe(200);
      expect(threemfAttachmentSchema.parse(await response.json()).sliced).toBe(true);
      expect(estimatesOf(await project(cookie, id))).toEqual({
        plates: [
          { estimatedMinutes: 91, filamentGrams: 31.5 },
          { estimatedMinutes: 45, filamentGrams: 12.4 },
          { estimatedMinutes: 1, filamentGrams: 0.8 },
        ],
        filaments: [
          { type: "PLA", color: "#F2F2F2", grams: 21.05 },
          { type: "PLA", color: "#1E1E1E", grams: 11.25 },
          { type: "PETG", color: "#D93B30", grams: 12.4 },
        ],
        totalMinutes: 137,
        estimateOrigin: "threemf",
        threemf: null,
      });
      expect((await download(cookie, id)).status).toBe(404);
      expect(await filesAddedSince(before)).toEqual([]);
    },
  );

  it("without slice data stores the file, keeps the estimates and says so", async () => {
    const cookie = await signedInUser();
    const id = await manualProject(cookie);
    const before = estimatesOf(await project(cookie, id));
    const bytes = sampleFile("unslicedProject");

    const response = await attach(cookie, id, bytes, "cube.3mf");

    expect(response.status).toBe(200);
    expect(threemfAttachmentSchema.parse(await response.json()).sliced).toBe(false);
    expect(estimatesOf(await project(cookie, id))).toEqual({
      ...before,
      threemf: { name: "cube.3mf", size: bytes.byteLength },
    });
    expect((await download(cookie, id)).bytes).toEqual(bytes);
  });

  // The limit here is 1 KB; every sample file is larger.
  const limited = createApp({
    db,
    registrationEnabled: true,
    ...testServices(config),
    uploadMaxBytes: 1024,
  });
  it.each([
    {
      name: "a file that is not a 3MF",
      bytes: new TextEncoder().encode("solid cube\nendsolid cube\n"),
      target: app,
      status: 415,
      error: "not_threemf",
    },
    {
      name: "a file over the upload limit",
      bytes: sampleFile("slicedSinglePlate"),
      target: limited,
      status: 413,
      error: "too_large",
    },
    {
      name: "a file whose slice data unpacks to more than the cap",
      bytes: sampleFile("oversizedSliceData"),
      target: app,
      status: 413,
      error: "slice_data_too_large",
    },
  ])("refuses $name and leaves the project as it was", async ({ bytes, target, status, error }) => {
    const cookie = await signedInUser();
    const id = await manualProject(cookie);
    await attached(cookie, id, "unslicedProject");
    const before = await project(cookie, id);
    const storedBefore = await storedFiles();

    const refused = await attach(cookie, id, bytes, "other.3mf", target);

    expect(refused.status).toBe(status);
    expect(await refused.json()).toEqual({ error });
    expect(await project(cookie, id)).toEqual(before);
    expect((await download(cookie, id)).bytes).toEqual(sampleFile("unslicedProject"));
    expect(await filesAddedSince(storedBefore)).toEqual([]);
  });

  it("without slice data replaces the file attached before and deletes it from storage", async () => {
    const cookie = await signedInUser();
    const id = await manualProject(cookie);
    const before = await storedFiles();
    await attached(cookie, id, "unslicedProject");

    const replaced = await attach(cookie, id, sampleFile("unslicedProject"), "cube v2.3mf");

    expect(replaced.status).toBe(200);
    expect(threemfAttachmentSchema.parse(await replaced.json()).project.threemf?.name).toBe(
      "cube v2.3mf",
    );
    expect((await download(cookie, id)).disposition).toContain("cube%20v2.3mf");
    expect(await filesAddedSince(before)).toHaveLength(1);
  });
});

describe("the 3MF of a project", () => {
  it("downloads for its owner under the name it was uploaded with", async () => {
    const cookie = await signedInUser();
    const id = await manualProject(cookie);
    const bytes = sampleFile("unslicedProject");
    expect((await attach(cookie, id, bytes, "Würfel 20 mm.3mf")).status).toBe(200);

    const downloaded = await download(cookie, id);

    expect(downloaded.status).toBe(200);
    expect(downloaded.bytes).toEqual(bytes);
    expect(downloaded.disposition).toContain("attachment");
    expect(downloaded.disposition).toContain("filename*=UTF-8''W%C3%BCrfel%2020%20mm.3mf");
  });

  it("of another user can be neither downloaded nor replaced", async () => {
    const owner = await signedInUser();
    const stranger = await signedInUser();
    const id = await manualProject(owner);
    await attached(owner, id, "unslicedProject");
    const before = await project(owner, id);
    const storedBefore = await storedFiles();

    const downloaded = await download(stranger, id);
    const replaced = await attach(stranger, id, sampleFile("unslicedProject"), "other.3mf");
    const read = await attach(stranger, id, sampleFile("slicedMultiPlate"));

    expect(downloaded.status).toBe(404);
    expect(replaced.status).toBe(404);
    expect(read.status).toBe(404);
    expect(await project(owner, id)).toEqual(before);
    expect(await filesAddedSince(storedBefore)).toEqual([]);
  });

  it("is deleted with the project", async () => {
    const cookie = await signedInUser();
    const id = await manualProject(cookie);
    const before = await storedFiles();
    await attached(cookie, id, "unslicedProject");

    const deleted = await app.request(`/api/projects/${id}`, {
      method: "DELETE",
      headers: { cookie },
    });

    expect(deleted.status).toBe(204);
    expect(await filesAddedSince(before)).toEqual([]);
  });
});

describe("a link for Bambu Studio", () => {
  // Links are signed with the time this clock reads, so a test can let one run out.
  let clock = Date.now();
  const clocked = createApp({
    db,
    registrationEnabled: true,
    ...testServices(config, makerWorldStandIn(config).fetch, () => clock),
  });
  const lifetime = threemfLinkLifetimeMinutes * 60 * 1000;

  async function linkTo(cookie: string, id: string) {
    const response = await clocked.request(`/api/projects/${id}/threemf/link`, {
      headers: { cookie },
    });
    return {
      status: response.status,
      path: response.ok ? threemfLinkSchema.parse(await response.json()).path : undefined,
    };
  }

  async function linkedProject(sample: SampleFile, name: string) {
    const cookie = await signedInUser();
    const id = await manualProject(cookie);
    expect((await attach(cookie, id, sampleFile(sample), name)).status).toBe(200);
    const { path } = await linkTo(cookie, id);
    if (path === undefined) {
      throw new Error("The project's 3MF has no link");
    }
    return { cookie, id, path };
  }

  // Without a session cookie, the way Bambu Studio asks for it.
  async function fetchWithoutSession(path: string) {
    const response = await clocked.request(path);
    return {
      status: response.status,
      disposition: response.headers.get("content-disposition"),
      bytes: new Uint8Array(await response.arrayBuffer()),
    };
  }

  it("downloads exactly the attached file without a session until just before it expires", async () => {
    clock = Date.now();
    const { path } = await linkedProject("unslicedProject", "Würfel 20 mm.3mf");

    clock += lifetime - 1000;
    const downloaded = await fetchWithoutSession(path);

    expect(downloaded.status).toBe(200);
    expect(downloaded.bytes).toEqual(sampleFile("unslicedProject"));
    expect(downloaded.disposition).toContain("filename*=UTF-8''W%C3%BCrfel%2020%20mm.3mf");
  });

  it("and the download keep the file attached before when a sliced file is read", async () => {
    clock = Date.now();
    const { cookie, id } = await linkedProject("unslicedProject", "cube.3mf");

    expect((await attach(cookie, id, sampleFile("slicedSinglePlate"))).status).toBe(200);
    const { path } = await linkTo(cookie, id);
    if (path === undefined) {
      throw new Error("The project's 3MF has no link after a sliced file was read");
    }

    expect((await fetchWithoutSession(path)).bytes).toEqual(sampleFile("unslicedProject"));
    expect((await download(cookie, id)).bytes).toEqual(sampleFile("unslicedProject"));
  });

  it("is refused once it has expired", async () => {
    clock = Date.now();
    const { path } = await linkedProject("unslicedProject", "cube.3mf");

    clock += lifetime;

    expect((await fetchWithoutSession(path)).status).toBe(403);
  });

  it.each([
    {
      name: "to name another file",
      alter: (path: string, other: string) =>
        path.replace(/[0-9a-f-]{36}/, /[0-9a-f-]{36}/.exec(other)?.[0] ?? ""),
    },
    {
      name: "to last longer",
      alter: (path: string) =>
        path.replace(/\.([0-9]+)\./, (_, expiry) => `.${Number(expiry) + 3600}.`),
    },
  ])("is refused when altered $name", async ({ alter }) => {
    clock = Date.now();
    const { path } = await linkedProject("unslicedProject", "cube.3mf");
    const other = await linkedProject("unslicedProject", "other.3mf");
    const altered = alter(path, other.path);
    expect(altered).not.toBe(path);

    const downloaded = await fetchWithoutSession(altered);

    expect(downloaded.status).toBe(403);
    expect(downloaded.bytes).toHaveLength(0);
  });

  it("is not handed out for the project of another user", async () => {
    clock = Date.now();
    const { id } = await linkedProject("unslicedProject", "cube.3mf");
    const stranger = await signedInUser();

    expect((await linkTo(stranger, id)).status).toBe(404);
  });
});
