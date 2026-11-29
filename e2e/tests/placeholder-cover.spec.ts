import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

// Projects are created through the API; adding them by hand has its own tests.
async function createByApi(
  page: Page,
  title: string,
  filaments: { type: string; color: string; grams: number }[],
): Promise<string> {
  const created = await page.request.post("/api/projects", {
    data: { title, plates: [{ estimatedMinutes: 90, filamentGrams: 30 }], filaments },
  });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

// The rendered colour of each layer, from the bottom of the piece up.
async function layerColors(cover: Locator): Promise<string[]> {
  const layers = await cover.getByTestId("cover-layer").evaluateAll((shapes) =>
    shapes.map((shape) => {
      const view = shape.ownerDocument.defaultView;
      if (view === null) {
        throw new Error("The cover is not shown in a window");
      }
      return {
        bottom: shape.getBoundingClientRect().bottom,
        fill: view.getComputedStyle(shape).fill,
      };
    }),
  );
  return layers.sort((a, b) => b.bottom - a.bottom).map(({ fill }) => fill);
}

const red = "rgb(192, 57, 43)";
const blue = "rgb(46, 134, 193)";

async function expectLayersInFilamentColours(cover: Locator) {
  await expect(cover).toBeVisible();
  await expect(cover).toHaveText("");
  const colors = await layerColors(cover);
  expect(colors[0]).toBe(red);
  expect(colors.at(-1)).toBe(blue);
  expect(new Set(colors)).toEqual(new Set([red, blue]));
}

test("a project without an image shows printed layers in its filament colours everywhere", async ({
  page,
}) => {
  await signUp(page);
  const id = await createByApi(page, "Desk organiser", [
    { type: "PLA", color: "#c0392b", grams: 20 },
    { type: "PETG", color: "#2e86c1", grams: 10 },
  ]);

  await page.goto("/ideas");
  await expectLayersInFilamentColours(
    page.getByTestId("idea-card").getByTestId("project-cover-placeholder"),
  );

  const queued = await page.request.post(`/api/projects/${id}/jobs`, { data: { quantity: 1 } });
  expect(queued.status()).toBe(201);
  await page.goto("/queue");
  await expectLayersInFilamentColours(
    page.getByTestId("queue-job").getByTestId("project-cover-placeholder"),
  );

  const [job] = (await queued.json()) as { id: string }[];
  if (job === undefined) {
    throw new Error("Queuing the project created no job");
  }
  const done = await page.request.patch(`/api/jobs/${job.id}`, { data: { status: "done" } });
  expect(done.status()).toBe(200);
  await page.goto("/printed");
  await expectLayersInFilamentColours(
    page.getByTestId("printed-job").getByTestId("project-cover-placeholder"),
  );
});

test("a project without filaments shows its layers in one neutral colour", async ({ page }) => {
  await signUp(page);
  await createByApi(page, "Spare part", []);

  await page.goto("/ideas");
  const cover = page.getByTestId("idea-card").getByTestId("project-cover-placeholder");
  await expect(cover).toBeVisible();
  const colors = await layerColors(cover);
  expect(colors.length).toBeGreaterThan(0);
  expect(new Set(colors).size).toBe(1);
});
