import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

type Job = { id: string; status: string; project: { title: string } };

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

async function createByApi(page: Page, title: string): Promise<string> {
  const created = await page.request.post("/api/projects", { data: { title } });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

// Projects and jobs are set up through the API; queuing and changing jobs have their own tests.
async function queueByApi(page: Page, title: string): Promise<Job> {
  const id = await createByApi(page, title);
  const queued = await page.request.post(`/api/projects/${id}/jobs`, { data: { quantity: 1 } });
  expect(queued.status()).toBe(201);
  const [job] = (await queued.json()) as Job[];
  if (job === undefined) {
    throw new Error(`Queuing ${title} created no job`);
  }
  return job;
}

async function changeByApi(page: Page, job: Job, status: string) {
  const changed = await page.request.patch(`/api/jobs/${job.id}`, { data: { status } });
  expect(changed.status()).toBe(200);
}

async function jobsByApi(page: Page, list: "queue" | "printed"): Promise<Job[]> {
  const response = await page.request.get(`/api/${list}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as Job[];
}

function queueJob(page: Page, title: string) {
  return page.getByTestId("queue-job").filter({ has: page.getByText(title, { exact: true }) });
}

function undo(page: Page) {
  return page.getByTestId("toast").getByTestId("toast-undo").click();
}

test("undoing done puts a printing job back at its place, still printing", async ({ page }) => {
  await signUp(page);
  await queueByApi(page, "A");
  const printing = await queueByApi(page, "B");
  await queueByApi(page, "C");
  await changeByApi(page, printing, "in_progress");
  await page.goto("/queue");
  const titles = page.getByTestId("queue-job").getByTestId("queue-job-title");
  await expect(titles).toHaveText(["A", "B", "C"]);

  await queueJob(page, "B").getByTestId("queue-job-finish").click();
  await expect(titles).toHaveText(["A", "C"]);
  await undo(page);

  await expect(titles).toHaveText(["A", "B", "C"]);
  await expect(queueJob(page, "B")).toHaveAttribute("data-status", "in_progress");
  await page.reload();
  await expect(titles).toHaveText(["A", "B", "C"]);
  await expect(queueJob(page, "B")).toHaveAttribute("data-status", "in_progress");
  expect(await jobsByApi(page, "printed")).toEqual([]);
});

test("undoing a removal puts a job of the project back at its place", async ({ page }) => {
  await signUp(page);
  for (const title of ["A", "B", "C"]) {
    await queueByApi(page, title);
  }
  await page.goto("/queue");
  const titles = page.getByTestId("queue-job").getByTestId("queue-job-title");

  await queueJob(page, "B").getByTestId("queue-job-menu").click();
  await page.getByTestId("queue-job-remove").click();
  await expect(titles).toHaveText(["A", "C"]);
  await undo(page);

  await expect(titles).toHaveText(["A", "B", "C"]);
  await expect(queueJob(page, "B")).toHaveAttribute("data-status", "queued");
  await page.reload();
  await expect(titles).toHaveText(["A", "B", "C"]);
});

test("undoing a misprint makes the job done again", async ({ page }) => {
  await signUp(page);
  const job = await queueByApi(page, "A");
  await changeByApi(page, job, "done");
  await page.goto("/printed");

  await page.getByTestId("printed-job-menu").click();
  await page.getByTestId("printed-job-send-back").click();
  await expect(page.getByTestId("printed-job")).toHaveCount(0);
  await undo(page);

  await expect(page.getByTestId("printed-job-title")).toHaveText(["A"]);
  expect(await jobsByApi(page, "queue")).toEqual([]);
});

test("undoing queuing removes exactly the jobs just queued", async ({ page }) => {
  await signUp(page);
  await queueByApi(page, "Earlier");
  await createByApi(page, "Hook");
  await page.goto("/ideas");

  await page.getByTestId("idea-queue").click();
  await page.getByTestId("queue-increase").click();
  await page.getByTestId("queue-confirm").click();
  await expect(page.getByTestId("idea-card")).toHaveCount(0);
  await undo(page);

  await expect(page.getByTestId("idea-title")).toHaveText(["Hook"]);
  const queue = await jobsByApi(page, "queue");
  expect(queue.map((job) => job.project.title)).toEqual(["Earlier"]);
});

test("a failed undo says so and shows what is saved", async ({ page }) => {
  await signUp(page);
  for (const title of ["A", "B"]) {
    await queueByApi(page, title);
  }
  await page.goto("/queue");
  const titles = page.getByTestId("queue-job").getByTestId("queue-job-title");

  await queueJob(page, "B").getByTestId("queue-job-menu").click();
  await page.getByTestId("queue-job-mark-done").click();
  await expect(titles).toHaveText(["A"]);
  await page.route("**/api/jobs/*", (route) => route.fulfill({ status: 500 }));
  await undo(page);

  await expect(page.getByTestId("toast-undo-failed")).toBeVisible();
  await expect(titles).toHaveText(["A"]);
});
