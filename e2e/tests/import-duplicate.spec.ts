import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

const url = "https://makerworld.com/en/models/1000016-stormlight-archive-bookmark#profileId-977265";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

async function loadLink(page: Page) {
  await page.getByTestId("add-project").click();
  await page.getByTestId("add-mode-link").click();
  await page.getByTestId("import-url-input").fill(url);
  await page.getByTestId("import-load").click();
  await expect(page.getByTestId("import-model")).toBeVisible();
}

async function importOnce(page: Page) {
  await loadLink(page);
  await expect(page.getByTestId("import-existing-notice")).toHaveCount(0);
  await page.getByTestId("import-confirm").click();
  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.getByTestId("idea-card")).toHaveCount(1);
}

test("importing a model again warns first, and cancelling adds nothing", async ({ page }) => {
  await signUp(page);
  await importOnce(page);

  await loadLink(page);
  await expect(page.getByTestId("import-existing-notice")).toHaveAttribute("data-place", "ideas");
  await page.getByTestId("import-cancel").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.getByTestId("idea-card")).toHaveCount(1);
});

test("a model imported again anyway becomes a second project", async ({ page }) => {
  await signUp(page);
  await importOnce(page);

  await loadLink(page);
  await expect(page.getByTestId("import-existing-notice")).toBeVisible();
  await page.getByTestId("import-confirm").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.getByTestId("idea-card")).toHaveCount(2);
});
