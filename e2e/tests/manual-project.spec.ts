import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("a project added by hand appears in Ideas with its total print time", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();

  await page.getByTestId("add-project").click();
  await page.getByTestId("add-mode-manual").click();
  await expect(page).toHaveURL(/\/add$/);

  await page.getByTestId("project-save").click();
  await expect(page.getByTestId("project-title-error")).toBeVisible();
  await expect(page).toHaveURL(/\/add$/);

  await page.getByTestId("project-title-input").fill("Desk organiser");
  await page.getByTestId("add-plate").click();
  await page.getByTestId("add-plate").click();
  const plates = page.getByTestId("plate-row");
  await plates.nth(0).getByTestId("plate-hours-input").fill("1");
  await plates.nth(0).getByTestId("plate-minutes-input").fill("35");
  await plates.nth(0).getByTestId("plate-grams-input").fill("40");
  await plates.nth(1).getByTestId("plate-minutes-input").fill("50");
  await plates.nth(1).getByTestId("plate-grams-input").fill("12");
  await page.getByTestId("add-filament").click();
  await page.getByTestId("filament-type-input").fill("PETG");
  await page.getByTestId("filament-grams-input").fill("52");
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  const card = page.getByTestId("idea-card");
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId("idea-title")).toHaveText("Desk organiser");
  await expect(card.getByTestId("idea-total-time")).toHaveAttribute("data-total-minutes", "145");
});

test("a link kept on a project added by hand opens from Ideas", async ({ page }) => {
  const link = "https://www.printables.com/model/1-desk-organizer";
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();

  await page.getByTestId("add-project").click();
  await page.getByTestId("add-mode-manual").click();
  await page.getByTestId("project-title-input").fill("Desk organiser");
  await page.getByTestId("project-link-input").fill("the one from the forum");
  await page.getByTestId("project-save").click();
  await expect(page.getByTestId("project-link-error")).toBeVisible();
  await expect(page).toHaveURL(/\/add$/);

  await page.getByTestId("project-link-input").fill(link);
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await page.getByTestId("idea-menu").click();
  const openLink = page.getByTestId("idea-open-link");
  await expect(openLink).toHaveAttribute("href", link);
  await expect(openLink).toHaveAttribute("target", "_blank");
});
