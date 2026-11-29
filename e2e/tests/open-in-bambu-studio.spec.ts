import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { devices, expect, type Page, test } from "@playwright/test";
import { sampleFilePath } from "@print-planner/threemf/fixtures";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

async function createByApi(page: Page, project: Record<string, unknown>): Promise<string> {
  const created = await page.request.post("/api/projects", { data: project });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  return id;
}

async function importByApi(page: Page): Promise<string> {
  const imported = await page.request.post("/api/imports", {
    data: {
      url: "https://makerworld.com/en/models/1000016-stormlight-archive-bookmark",
      profileIds: ["977265"],
    },
  });
  expect(imported.status()).toBe(201);
  const [{ id }] = (await imported.json()) as [{ id: string }];
  return id;
}

const threemf = readFileSync(sampleFilePath("unslicedProject"));

async function attachByApi(page: Page, projectId: string, name: string) {
  const attached = await page.request.put(`/api/projects/${projectId}/threemf`, {
    multipart: { threemf: { name, mimeType: "model/3mf", buffer: threemf } },
  });
  expect(attached.status()).toBe(200);
}

// The link forms Bambu Studio registers: the download address in the file parameter on Windows,
// right after the scheme on macOS. Both carry the name to save the file under after the address.
const desktops = [
  {
    platform: "Windows",
    userAgent: devices["Desktop Chrome"].userAgent,
    prefix: "bambustudio://open?file=",
  },
  {
    platform: "macOS",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36",
    prefix: "bambustudioopen://",
  },
];

for (const { platform, userAgent, prefix } of desktops) {
  test.describe(`on ${platform}`, () => {
    test.use({ userAgent });

    test("the Bambu Studio button hands over a link to exactly the attached 3MF that downloads without a session", async ({
      page,
      playwright,
      baseURL,
    }) => {
      await signUp(page);
      const id = await createByApi(page, { title: "Test cube" });
      await attachByApi(page, id, "Würfel 20 mm.3mf");
      await page.goto(`/projects/${id}`);

      const button = page.getByTestId("project-bambu-studio");
      await expect(button).toHaveAttribute("data-target", "threemf");
      await expect(button).toHaveAttribute("href", /^bambustudio/);
      const href = (await button.getAttribute("href")) ?? "";
      expect(href.startsWith(prefix)).toBe(true);
      const [downloadUrl = "", name] = decodeURIComponent(href.slice(prefix.length)).split(
        "&name=",
      );
      expect(name).toBe("Würfel 20 mm.3mf");
      expect(new URL(downloadUrl).origin).toBe(baseURL);

      const withoutSession = await playwright.request.newContext();
      const downloaded = await withoutSession.get(downloadUrl);
      expect(downloaded.status()).toBe(200);
      expect(Buffer.compare(await downloaded.body(), threemf)).toBe(0);
      await withoutSession.dispose();
    });
  });
}

test("a MakerWorld project without a 3MF links to its profile on MakerWorld, and to Bambu Studio once it has one", async ({
  page,
}) => {
  await signUp(page);
  const id = await importByApi(page);
  await page.goto(`/projects/${id}`);

  const button = page.getByTestId("project-bambu-studio");
  await expect(button).toHaveAttribute("data-target", "makerworld");
  await expect(button).toHaveAttribute(
    "href",
    /^https:\/\/makerworld\.com\/en\/models\/1000016-[^#]*#profileId-977265$/,
  );
  await expect(button).toHaveAttribute("target", "_blank");

  await attachByApi(page, id, "bookmark.3mf");
  await page.reload();
  await expect(button).toHaveAttribute("data-target", "threemf");
  await expect(button).toHaveAttribute("href", /^bambustudio:\/\/open\?file=/);
});

test("a manual project without a 3MF has no Bambu Studio button", async ({ page }) => {
  await signUp(page);
  const id = await createByApi(page, { title: "Desk organiser" });
  await page.goto(`/projects/${id}`);

  await expect(page.getByTestId("project-title")).toBeVisible();
  await expect(page.getByTestId("project-bambu-studio")).toHaveCount(0);
});

for (const phone of ["Pixel 7", "iPhone 15"] as const) {
  test.describe(`on a phone like the ${phone}`, () => {
    const { userAgent, viewport, isMobile, hasTouch } = devices[phone];
    test.use({ userAgent, viewport, isMobile, hasTouch });

    test("no project shows a Bambu Studio button", async ({ page }) => {
      await signUp(page);
      const withThreemf = await createByApi(page, { title: "Test cube" });
      await attachByApi(page, withThreemf, "cube.3mf");
      const imported = await importByApi(page);

      for (const id of [withThreemf, imported]) {
        await page.goto(`/projects/${id}`);
        await expect(page.getByTestId("project-title")).toBeVisible();
        await expect(page.getByTestId("project-bambu-studio")).toHaveCount(0);
      }
    });
  });
}
