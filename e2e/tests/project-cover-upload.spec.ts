import { randomUUID } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

// A plain grey PNG; images of different widths tell apart which one the page shows.
function png(width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x80)]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", pixels),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function image(name: string, width: number) {
  return { name, mimeType: "image/png", buffer: png(width, 3) };
}

async function openManualForm(page: Page) {
  await page.goto("/add");
  await page.getByTestId("add-mode-manual").click();
  await page.getByTestId("project-title-input").fill("Desk organiser");
}

async function editOnlyIdea(page: Page) {
  await page.getByTestId("idea-menu").click();
  await page.getByTestId("idea-edit").click();
  await expect(page.getByTestId("project-form")).toBeVisible();
}

test("an image chosen for a project added by hand becomes its cover, and can be replaced and removed", async ({
  page,
}) => {
  await signUp(page);
  await openManualForm(page);
  await page.getByTestId("project-cover-input").setInputFiles(image("organiser.png", 4));
  await expect(page.getByTestId("project-cover-preview")).toHaveJSProperty("naturalWidth", 4);
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  const card = page.getByTestId("idea-card");
  await expect(card.getByTestId("project-cover-image")).toHaveJSProperty("naturalWidth", 4);

  await editOnlyIdea(page);
  await expect(page.getByTestId("project-cover-preview")).toHaveJSProperty("naturalWidth", 4);
  await page.getByTestId("project-cover-input").setInputFiles(image("better-photo.png", 6));
  await expect(page.getByTestId("project-cover-preview")).toHaveJSProperty("naturalWidth", 6);
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(card.getByTestId("project-cover-image")).toHaveJSProperty("naturalWidth", 6);

  await editOnlyIdea(page);
  await page.getByTestId("project-cover-remove").click();
  await expect(page.getByTestId("project-cover-preview")).toHaveCount(0);
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(card.getByTestId("project-cover-placeholder")).toBeVisible();
  await expect(card.getByTestId("project-cover-image")).toHaveCount(0);
  await page.reload();
  await expect(card.getByTestId("project-cover-placeholder")).toBeVisible();
});

test("on a phone, the form refuses a file that is not an image or too large, and keeps the image it had", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signUp(page);
  const limit = await page.request.get("/api/upload-limit");
  expect(limit.status()).toBe(200);
  const { maxBytes } = (await limit.json()) as { maxBytes: number };
  await openManualForm(page);
  const preview = page.getByTestId("project-cover-preview");
  const error = page.getByTestId("project-cover-error");
  await page.getByTestId("project-cover-input").setInputFiles(image("organiser.png", 4));
  await expect(preview).toHaveJSProperty("naturalWidth", 4);

  await page.getByTestId("project-cover-input").setInputFiles({
    name: "notes.png",
    mimeType: "image/png",
    buffer: Buffer.from("These are notes, not an image."),
  });
  await expect(error).toHaveAttribute("data-reason", "unsupportedType");
  await expect(preview).toHaveJSProperty("naturalWidth", 4);

  await page.getByTestId("project-cover-input").setInputFiles({
    name: "huge.png",
    mimeType: "image/png",
    buffer: Buffer.concat([png(4, 3), Buffer.alloc(maxBytes)]),
  });
  await expect(error).toHaveAttribute("data-reason", "tooLarge");
  await expect(preview).toHaveJSProperty("naturalWidth", 4);
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);

  await page.getByTestId("project-save").click();
  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.getByTestId("idea-card").getByTestId("project-cover-image")).toHaveJSProperty(
    "naturalWidth",
    4,
  );
});

test("an imported project's form offers no image", async ({ page }) => {
  await signUp(page);
  const imported = await page.request.post("/api/imports", {
    data: {
      url: "https://makerworld.com/en/models/1000016-stormlight-archive-bookmark",
      profileIds: ["977265"],
    },
  });
  expect(imported.status()).toBe(201);
  const [{ id }] = (await imported.json()) as [{ id: string }];

  await page.goto(`/projects/${id}/edit`);

  await expect(page.getByTestId("project-form")).toBeVisible();
  await expect(page.getByTestId("project-cover-picker")).toHaveCount(0);
});
