import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

async function addProject(page: Page, title: string, plateMinutes: string) {
  await page.getByTestId("add-project").click();
  await page.getByTestId("add-mode-manual").click();
  await page.getByTestId("project-title-input").fill(title);
  await page.getByTestId("add-plate").click();
  await page.getByTestId("plate-minutes-input").fill(plateMinutes);
  await page.getByTestId("project-save").click();
  await expect(page).toHaveURL(/\/ideas$/);
}

function card(page: Page, title: string) {
  return page.getByTestId("idea-card").filter({ has: page.getByText(title, { exact: true }) });
}

test("an edited project shows its changes in Ideas", async ({ page }) => {
  await signUp(page);
  await addProject(page, "Cable clip", "20");

  await card(page, "Cable clip").getByTestId("idea-menu").click();
  await page.getByTestId("idea-edit").click();
  await expect(page.getByTestId("project-title-input")).toHaveValue("Cable clip");
  await page.getByTestId("project-title-input").fill("Cable clip, double");
  await page.getByTestId("add-plate").click();
  const plates = page.getByTestId("plate-row");
  await plates.nth(1).getByTestId("plate-hours-input").fill("1");
  await plates.nth(1).getByTestId("plate-minutes-input").fill("5");
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  const edited = page.getByTestId("idea-card");
  await expect(edited).toHaveCount(1);
  await expect(edited.getByTestId("idea-title")).toHaveText("Cable clip, double");
  await expect(edited.getByTestId("idea-total-time")).toHaveAttribute("data-total-minutes", "85");

  await edited.getByTestId("idea-menu").click();
  await page.getByTestId("idea-edit").click();
  await expect(page.getByTestId("plate-row")).toHaveCount(2);
});

test("a deleted project is gone from Ideas, also after reloading", async ({ page }) => {
  await signUp(page);
  await addProject(page, "Cable clip", "20");
  await addProject(page, "Desk organiser", "35");

  await card(page, "Desk organiser").getByTestId("idea-menu").click();
  await page.getByTestId("idea-delete").click();
  await page.getByTestId("delete-project-confirm").click();

  await expect(page.getByTestId("delete-project-dialog")).toBeHidden();
  await expect(page.getByTestId("idea-card")).toHaveCount(1);
  await page.reload();
  await expect(page.getByTestId("idea-title")).toHaveText(["Cable clip"]);
});
