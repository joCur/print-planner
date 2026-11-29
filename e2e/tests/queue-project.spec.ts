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

async function queue(page: Page, title: string, quantity: number) {
  await card(page, title).getByTestId("idea-queue").click();
  for (let copy = 1; copy < quantity; copy += 1) {
    await page.getByTestId("queue-increase").click();
  }
  await expect(page.getByTestId("queue-quantity")).toHaveAttribute(
    "data-quantity",
    String(quantity),
  );
  await page.getByTestId("queue-confirm").click();
  await expect(page.getByTestId("queue-sheet")).toBeHidden();
}

test("projects queued with a quantity leave Ideas and line up in the queue", async ({ page }) => {
  await signUp(page);
  await addProject(page, "Desk organiser", "35");
  await addProject(page, "Cable clip", "20");
  await addProject(page, "Hook", "10");

  await queue(page, "Desk organiser", 3);
  await queue(page, "Cable clip", 1);

  await expect(page.getByTestId("idea-title")).toHaveText(["Hook"]);
  await page.goto("/queue");
  const jobs = page.getByTestId("queue-job");
  await expect(jobs.getByTestId("queue-job-title")).toHaveText([
    "Desk organiser",
    "Desk organiser",
    "Desk organiser",
    "Cable clip",
  ]);
  for (const [index, minutes] of ["35", "35", "35", "20"].entries()) {
    await expect(jobs.nth(index).getByTestId("queue-job-time")).toHaveAttribute(
      "data-total-minutes",
      minutes,
    );
  }
});
