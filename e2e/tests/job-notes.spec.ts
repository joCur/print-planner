import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

type Job = { id: string; note: string | null };

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

async function createByApi(page: Page, title: string, notes?: string): Promise<string> {
  const created = await page.request.post("/api/projects", { data: { title, notes } });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

// Projects and jobs are set up through the API; queuing from the sheet has its own test.
async function queueByApi(
  page: Page,
  projectId: string,
  quantity: number,
  note: string | null,
): Promise<Job[]> {
  const queued = await page.request.post(`/api/projects/${projectId}/jobs`, {
    data: { quantity, note },
  });
  expect(queued.status()).toBe(201);
  return (await queued.json()) as Job[];
}

async function finishByApi(page: Page, job: Job | undefined) {
  if (job === undefined) {
    throw new Error("The test set up fewer jobs than it uses");
  }
  const changed = await page.request.patch(`/api/jobs/${job.id}`, { data: { status: "done" } });
  expect(changed.status()).toBe(200);
}

function queueJob(page: Page, title: string) {
  return page.getByTestId("queue-job").filter({ has: page.getByText(title, { exact: true }) });
}

async function expectNoHorizontalScroll(page: Page) {
  // A string, because the end-to-end project has no DOM types.
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);
}

test("queuing with a note gives every copy that note", async ({ page }) => {
  await signUp(page);
  await createByApi(page, "Vase");
  await page.goto("/ideas");

  await page.getByTestId("idea-queue").click();
  await page.getByTestId("queue-increase").click();
  await page.getByTestId("queue-note").fill("Gift for Anna");
  await page.getByTestId("queue-confirm").click();
  await expect(page.getByTestId("idea-card")).toHaveCount(0);
  await page.goto("/queue");

  await expect(page.getByTestId("queue-job-note")).toHaveText(["Gift for Anna", "Gift for Anna"]);
});

test("a note changes and goes for one copy only", async ({ page }) => {
  await signUp(page);
  const projectId = await createByApi(page, "Vase");
  await queueByApi(page, projectId, 2, "Gift for Anna");
  await page.goto("/queue");
  const jobs = page.getByTestId("queue-job");
  const notes = page.getByTestId("queue-job-note");

  await jobs.nth(1).getByTestId("queue-job-menu").click();
  await page.getByTestId("queue-job-edit-note").click();
  await page.getByTestId("job-note-input").fill("Gift for Ben");
  await page.getByTestId("job-note-save").click();
  await expect(notes).toHaveText(["Gift for Anna", "Gift for Ben"]);

  await jobs.nth(0).getByTestId("queue-job-note-open").click();
  await expect(page.getByTestId("job-note-input")).toHaveValue("Gift for Anna");
  await page.getByTestId("job-note-input").fill("");
  await page.getByTestId("job-note-save").click();
  await expect(notes).toHaveText(["Gift for Ben"]);

  await page.reload();
  await expect(jobs.nth(0).getByTestId("queue-job-note")).toHaveCount(0);
  await expect(jobs.nth(1).getByTestId("queue-job-note")).toHaveText("Gift for Ben");
});

test("a finished job keeps its note under Printed and on the project page", async ({ page }) => {
  await signUp(page);
  const projectId = await createByApi(page, "Vase");
  const [job] = await queueByApi(page, projectId, 1, "Gift for Anna");
  await finishByApi(page, job);

  await page.goto("/printed");
  await expect(page.getByTestId("printed-job-note")).toHaveText("Gift for Anna");
  await page.getByTestId("printed-job-title").getByTestId("project-link").click();
  await expect(page.getByTestId("project-job-note")).toHaveText("Gift for Anna");
});

test("undoing a removal brings the job back with its note", async ({ page }) => {
  await signUp(page);
  for (const [title, note] of [
    ["A", null],
    ["B", "Gift for Anna"],
    ["C", null],
  ] as const) {
    await queueByApi(page, await createByApi(page, title), 1, note);
  }
  await page.goto("/queue");
  const titles = page.getByTestId("queue-job").getByTestId("queue-job-title");

  await queueJob(page, "B").getByTestId("queue-job-menu").click();
  await page.getByTestId("queue-job-remove").click();
  await expect(titles).toHaveText(["A", "C"]);
  await page.getByTestId("toast").getByTestId("toast-undo").click();

  await expect(titles).toHaveText(["A", "B", "C"]);
  await expect(queueJob(page, "B").getByTestId("queue-job-note")).toHaveText("Gift for Anna");
  await page.reload();
  await expect(queueJob(page, "B").getByTestId("queue-job-note")).toHaveText("Gift for Anna");
});

test("an idea card shows the first line of the project's notes", async ({ page }) => {
  await signUp(page);
  await createByApi(page, "Vase", "Gift for Anna\nUse the green silk PLA");

  await page.goto("/ideas");

  await expect(page.getByTestId("idea-note")).toHaveText("Gift for Anna");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test("long notes never make the queue or Printed scroll sideways", async ({ page }) => {
    await signUp(page);
    const longNote = `Gift for ${"a".repeat(191)}`;
    const projectId = await createByApi(page, "Vase");
    const [printed] = await queueByApi(page, projectId, 1, longNote);
    await finishByApi(page, printed);
    await queueByApi(page, projectId, 1, longNote);

    await page.goto("/queue");
    await expect(page.getByTestId("queue-job-note")).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.goto("/printed");
    await expect(page.getByTestId("printed-job-note")).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});
