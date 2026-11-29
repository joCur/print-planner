import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

// The queue is set up through the API; creating and queuing projects has its own tests.
async function queueByApi(page: Page, title: string) {
  const created = await page.request.post("/api/projects", { data: { title } });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const queued = await page.request.post(`/api/projects/${id}/jobs`, { data: { quantity: 1 } });
  expect(queued.status()).toBe(201);
}

test("moving a job to the front keeps the new order after reloading", async ({ page }) => {
  await signUp(page);
  for (const title of ["A", "B", "C"]) {
    await queueByApi(page, title);
  }
  await page.goto("/queue");
  const titles = page.getByTestId("queue-job").getByTestId("queue-job-title");
  await expect(titles).toHaveText(["A", "B", "C"]);

  await page.getByTestId("queue-sort").click();
  const jobC = page.getByTestId("queue-job").filter({ has: page.getByText("C", { exact: true }) });
  await jobC.getByTestId("queue-move-up").click();
  await expect(titles).toHaveText(["A", "C", "B"]);
  const saved = page.waitForResponse(
    (response) => response.url().endsWith("/api/queue") && response.request().method() === "PUT",
  );
  await jobC.getByTestId("queue-move-up").click();
  await expect(titles).toHaveText(["C", "A", "B"]);
  expect((await saved).status()).toBe(200);
  await expect(jobC.getByTestId("queue-move-up")).toBeDisabled();
  await page.getByTestId("queue-sort").click();
  await expect(page.getByTestId("queue-move-up")).toHaveCount(0);

  await page.reload();
  await expect(titles).toHaveText(["C", "A", "B"]);
});
