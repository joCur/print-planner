import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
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

async function openManualForm(page: Page, title: string) {
  await page.goto("/add");
  await page.getByTestId("add-mode-manual").click();
  await page.getByTestId("project-title-input").fill(title);
}

// An STL picked by mistake, the file most often confused with a 3MF.
const stl = {
  name: "cube.stl",
  mimeType: "model/stl",
  buffer: Buffer.from("solid cube\nendsolid cube\n"),
};

// Just inside the card's rounded top left corner, away from its title and its buttons.
const cardCorner = { position: { x: 14, y: 14 } };

test("a 3MF attached on a project's page is kept without slice data, replaces the estimate without being kept with slice data, and the kept one downloads", async ({
  page,
}) => {
  await signUp(page);
  const id = await createByApi(page, {
    title: "Desk organiser",
    plates: [{ estimatedMinutes: 300, filamentGrams: 120 }],
  });
  await page.goto(`/projects/${id}`);
  const section = page.getByTestId("project-threemf");
  const input = section.getByTestId("threemf-input");
  const total = page.getByTestId("project-plates-total");

  await input.setInputFiles(stl);
  await expect(section.getByTestId("threemf-error")).toHaveAttribute("data-reason", "not_threemf");

  await input.setInputFiles(sampleFilePath("unslicedProject"));
  await expect(section.getByTestId("threemf-status")).toHaveAttribute("data-sliced", "false");
  await expect(section.getByTestId("threemf-file-name")).toHaveText("unsliced-project.3mf");
  await expect(section.getByTestId("threemf-error")).toHaveCount(0);
  await expect(total).toHaveAttribute("data-total-minutes", "300");

  await input.setInputFiles(sampleFilePath("slicedMultiPlate"));
  await expect(section.getByTestId("threemf-status")).toHaveAttribute("data-sliced", "true");
  await expect(total).toHaveAttribute("data-total-minutes", "137");
  await expect(page.getByTestId("project-plate")).toHaveCount(3);
  await expect(page.getByTestId("project-filament-type")).toHaveText(["PLA", "PLA", "PETG"]);
  await expect(section.getByTestId("threemf-file-name")).toHaveText("unsliced-project.3mf");

  const downloading = page.waitForEvent("download");
  await section.getByTestId("threemf-download").click();
  expect((await downloading).suggestedFilename()).toBe("unsliced-project.3mf");
});

test("a sliced 3MF chosen while adding a project by hand brings its plates and filaments without being kept, and a refused one can be swapped", async ({
  page,
}) => {
  await signUp(page);
  await openManualForm(page, "Test cubes");

  await page.getByTestId("threemf-input").setInputFiles(stl);
  await page.getByTestId("project-save").click();
  await expect(page.getByTestId("threemf-error")).toHaveAttribute("data-reason", "not_threemf");

  await page.getByTestId("threemf-input").setInputFiles(sampleFilePath("slicedMultiPlate"));
  await expect(page.getByTestId("threemf-error")).toHaveCount(0);
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.getByTestId("toast-notice")).toBeVisible();
  await expect(page.getByTestId("idea-card")).toHaveCount(1);
  await page.getByTestId("idea-card").click(cardCorner);
  await expect(page.getByTestId("project-plates-total")).toHaveAttribute(
    "data-total-minutes",
    "137",
  );
  await expect(page.getByTestId("project-threemf")).toBeVisible();
  await expect(page.getByTestId("threemf-file-name")).toHaveCount(0);
});

test("a 3MF without slice data chosen while adding a project keeps the entered plates and says so", async ({
  page,
}) => {
  await signUp(page);
  await openManualForm(page, "Desk organiser");
  await page.getByTestId("add-plate").click();
  await page.getByTestId("plate-hours-input").fill("5");
  await page.getByTestId("threemf-input").setInputFiles(sampleFilePath("unslicedProject"));
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.getByTestId("toast-notice")).toBeVisible();
  await page.getByTestId("idea-card").click(cardCorner);
  await expect(page.getByTestId("project-plates-total")).toHaveAttribute(
    "data-total-minutes",
    "300",
  );
  await expect(page.getByTestId("threemf-file-name")).toHaveText("unsliced-project.3mf");
});
