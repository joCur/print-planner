import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  // Without this the tests would pass against a secure context and prove nothing.
  expect(await page.evaluate<boolean>("window.isSecureContext")).toBe(false);
});

test("over plain HTTP, a project added by hand with a plate and a filament is saved", async ({
  page,
}) => {
  await signUp(page);
  await page.getByTestId("add-project").click();
  await page.getByTestId("add-mode-manual").click();
  await page.getByTestId("project-title-input").fill("Desk organiser");
  await page.getByTestId("add-plate").click();
  await page.getByTestId("plate-hours-input").fill("1");
  await page.getByTestId("plate-minutes-input").fill("35");
  await page.getByTestId("add-filament").click();
  await page.getByTestId("filament-type-input").fill("PETG");
  await page.getByTestId("filament-grams-input").fill("52");
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  const card = page.getByTestId("idea-card");
  await expect(card.getByTestId("idea-title")).toHaveText("Desk organiser");
  await expect(card.getByTestId("idea-total-time")).toHaveAttribute("data-total-minutes", "95");
});

test("over plain HTTP, an imported project opens for editing with its plates and filaments", async ({
  page,
}) => {
  await signUp(page);
  await page.getByTestId("add-project").click();
  await page
    .getByTestId("import-url-input")
    .fill("https://makerworld.com/en/models/1000016-stormlight-archive-bookmark#profileId-2979908");
  await page.getByTestId("import-load").click();
  await page.getByTestId("import-confirm").click();
  await expect(page).toHaveURL(/\/ideas$/);
  const card = page.getByTestId("idea-card");
  await expect(card.getByTestId("idea-total-time")).toHaveAttribute("data-total-minutes", "370");

  await card.getByTestId("idea-menu").click();
  await page.getByTestId("idea-edit").click();
  await expect(page.getByTestId("plate-row").first()).toBeVisible();
  await expect(page.getByTestId("filament-row").first()).toBeVisible();
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(card.getByTestId("idea-total-time")).toHaveAttribute("data-total-minutes", "370");
});
