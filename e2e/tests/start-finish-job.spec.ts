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

test("a started job stays in place, and done jobs move to Printed newest first", async ({
  page,
}) => {
  await signUp(page);
  for (const title of ["A", "B", "C"]) {
    await queueByApi(page, title);
  }
  await page.goto("/queue");
  const jobs = page.getByTestId("queue-job");
  const titles = jobs.getByTestId("queue-job-title");
  const job = (title: string) => jobs.filter({ has: page.getByText(title, { exact: true }) });
  await expect(titles).toHaveText(["A", "B", "C"]);

  await job("B").getByTestId("queue-job-start").click();
  await expect(job("B")).toHaveAttribute("data-status", "in_progress");
  await expect(job("B").getByTestId("queue-job-printing")).toBeVisible();
  await expect(titles).toHaveText(["A", "B", "C"]);

  await job("B").getByTestId("queue-job-finish").click();
  await expect(titles).toHaveText(["A", "C"]);
  await job("C").getByTestId("queue-job-menu").click();
  await page.getByTestId("queue-job-mark-done").click();
  await expect(titles).toHaveText(["A"]);

  await page.reload();
  await expect(titles).toHaveText(["A"]);
  await page.goto("/printed");
  const printed = page.getByTestId("printed-job");
  await expect(printed.getByTestId("printed-job-title")).toHaveText(["C", "B"]);
  for (const completed of await printed.getByTestId("printed-job-completed").all()) {
    await expect(completed).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);
  }
});

test("a job that was not started after all waits again at its place", async ({ page }) => {
  await signUp(page);
  for (const title of ["A", "B", "C"]) {
    await queueByApi(page, title);
  }
  await page.goto("/queue");
  const jobs = page.getByTestId("queue-job");
  const titles = jobs.getByTestId("queue-job-title");
  const job = (title: string) => jobs.filter({ has: page.getByText(title, { exact: true }) });
  await job("B").getByTestId("queue-job-start").click();
  await expect(job("B")).toHaveAttribute("data-status", "in_progress");

  await job("B").getByTestId("queue-job-menu").click();
  await page.getByTestId("queue-job-not-started").click();
  await expect(job("B")).toHaveAttribute("data-status", "queued");
  await expect(titles).toHaveText(["A", "B", "C"]);

  await page.reload();
  await expect(job("B")).toHaveAttribute("data-status", "queued");
  await expect(titles).toHaveText(["A", "B", "C"]);
  await expect(job("B").getByTestId("queue-job-start")).toBeVisible();
});
