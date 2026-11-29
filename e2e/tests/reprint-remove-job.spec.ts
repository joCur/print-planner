import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

// The queue is set up through the API; creating, queuing and finishing jobs have their own tests.
async function queueByApi(page: Page, title: string): Promise<string> {
  const created = await page.request.post("/api/projects", { data: { title } });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const queued = await page.request.post(`/api/projects/${id}/jobs`, { data: { quantity: 1 } });
  expect(queued.status()).toBe(201);
  const [job] = (await queued.json()) as { id: string }[];
  if (!job) {
    throw new Error("Queuing returned no job");
  }
  return job.id;
}

async function finishByApi(page: Page, jobId: string) {
  const done = await page.request.patch(`/api/jobs/${jobId}`, { data: { status: "done" } });
  expect(done.status()).toBe(200);
}

test("a removed job leaves the queue and its project returns to Ideas", async ({ page }) => {
  await signUp(page);
  for (const title of ["A", "B", "C"]) {
    await queueByApi(page, title);
  }
  await page.goto("/queue");
  const jobs = page.getByTestId("queue-job");
  const titles = jobs.getByTestId("queue-job-title");
  await expect(titles).toHaveText(["A", "B", "C"]);

  await jobs
    .filter({ has: page.getByText("B", { exact: true }) })
    .getByTestId("queue-job-menu")
    .click();
  await page.getByTestId("queue-job-remove").click();
  await expect(titles).toHaveText(["A", "C"]);

  await page.reload();
  await expect(titles).toHaveText(["A", "C"]);
  await page.goto("/ideas");
  await expect(page.getByTestId("idea-title")).toHaveText(["B"]);
});

test("a misprint goes back to the end of the queue, and printing again keeps the done job", async ({
  page,
}) => {
  await signUp(page);
  const misprint = await queueByApi(page, "Misprint");
  const finished = await queueByApi(page, "Finished");
  await queueByApi(page, "Waiting");
  await finishByApi(page, misprint);
  await finishByApi(page, finished);

  await page.goto("/printed");
  const printed = page.getByTestId("printed-job");
  const printedTitles = printed.getByTestId("printed-job-title");
  await expect(printedTitles).toHaveText(["Finished", "Misprint"]);

  await printed
    .filter({ has: page.getByText("Misprint", { exact: true }) })
    .getByTestId("printed-job-menu")
    .click();
  await page.getByTestId("printed-job-send-back").click();
  await expect(printedTitles).toHaveText(["Finished"]);

  const printAgain = printed
    .filter({ has: page.getByText("Finished", { exact: true }) })
    .getByTestId("printed-job-print-again");
  await printAgain.click();
  await expect(printAgain).toHaveAttribute("data-queued", "true");

  await page.reload();
  await expect(printedTitles).toHaveText(["Finished"]);
  await page.goto("/queue");
  const queue = page.getByTestId("queue-job");
  await expect(queue.getByTestId("queue-job-title")).toHaveText([
    "Waiting",
    "Misprint",
    "Finished",
  ]);
  await expect(queue.filter({ has: page.getByText("Misprint", { exact: true }) })).toHaveAttribute(
    "data-status",
    "queued",
  );
});
