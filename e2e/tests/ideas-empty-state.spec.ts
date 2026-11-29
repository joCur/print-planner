import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

async function queueTheIdea(page: Page) {
  await page.getByTestId("idea-queue").click();
  await page.getByTestId("queue-confirm").click();
  await expect(page.getByTestId("queue-sheet")).toBeHidden();
}

async function deleteTheIdea(page: Page) {
  await page.getByTestId("idea-menu").click();
  await page.getByTestId("idea-delete").click();
  await page.getByTestId("delete-project-confirm").click();
  await expect(page.getByTestId("delete-project-dialog")).toBeHidden();
}

for (const { outcome, leave } of [
  { outcome: "queued", leave: queueTheIdea },
  { outcome: "deleted", leave: deleteTheIdea },
]) {
  test(`Ideas show their empty state without ideas and again once the last idea is ${outcome}`, async ({
    page,
  }) => {
    await signUp(page);
    await page.goto("/ideas");
    const emptyState = page.getByTestId("empty-state");
    await expect(emptyState).toBeVisible();

    const created = await page.request.post("/api/projects", {
      data: { title: "Cable clip", plates: [{ estimatedMinutes: 20, filamentGrams: 5 }] },
    });
    expect(created.status()).toBe(201);
    await page.reload();
    await expect(page.getByTestId("idea-card")).toHaveCount(1);
    await expect(emptyState).toHaveCount(0);

    await leave(page);

    await expect(emptyState).toBeVisible();
    await expect(page.getByTestId("idea-card")).toHaveCount(0);
  });
}
