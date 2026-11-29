import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";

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

async function openQueue(page: Page, titles: string[]): Promise<Locator> {
  await signUp(page);
  for (const title of titles) {
    await queueByApi(page, title);
  }
  await page.goto("/queue");
  const shown = page.getByTestId("queue-job").getByTestId("queue-job-title");
  await expect(shown).toHaveText(titles);
  return shown;
}

function job(page: Page, title: string): Locator {
  return page.getByTestId("queue-job").filter({ has: page.getByText(title, { exact: true }) });
}

function queueSaved(page: Page) {
  return page.waitForResponse(
    (response) => response.url().endsWith("/api/queue") && response.request().method() === "PUT",
  );
}

// Moves the pointer in steps, as a hand would, so the drag starts and passes over the target.
async function drag(page: Page, handle: Locator, target: Locator) {
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  if (from === null || to === null) {
    throw new Error("The handle or the target is not on screen");
  }
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + to.height / 4, { steps: 12 });
  await page.mouse.up();
}

test("dragging a job by its handle keeps the new order after reloading", async ({ page }) => {
  const titles = await openQueue(page, ["A", "B", "C"]);

  const saved = queueSaved(page);
  await drag(page, job(page, "C").getByTestId("queue-job-handle"), job(page, "A"));
  await expect(titles).toHaveText(["C", "A", "B"]);
  expect((await saved).status()).toBe(200);

  await page.reload();
  await expect(titles).toHaveText(["C", "A", "B"]);
});

test("moving a job with the keyboard keeps the new order after reloading", async ({ page }) => {
  const titles = await openQueue(page, ["A", "B", "C"]);

  const saved = queueSaved(page);
  const handle = job(page, "A").getByTestId("queue-job-handle");
  await handle.focus();
  await page.keyboard.press("Space");
  await expect(handle).toHaveAttribute("aria-pressed", "true");
  // dnd-kit starts listening for arrow keys in a timer after the pick-up has rendered; a person is
  // never that fast, a test is.
  await page.evaluate("new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))");
  await page.keyboard.press("ArrowDown");
  // Dropping before B has made room would drop A where it started.
  await expect
    .poll(async () => {
      const a = await job(page, "A").getByTestId("queue-job-title").boundingBox();
      const b = await job(page, "B").getByTestId("queue-job-title").boundingBox();
      return a !== null && b !== null && b.y < a.y;
    })
    .toBe(true);
  await page.keyboard.press("Space");
  await expect(titles).toHaveText(["B", "A", "C"]);
  expect((await saved).status()).toBe(200);

  await page.reload();
  await expect(titles).toHaveText(["B", "A", "C"]);
});

test("an order that could not be saved is taken back", async ({ page }) => {
  const titles = await openQueue(page, ["A", "B"]);
  await page.route("**/api/queue", (route) =>
    route.request().method() === "PUT" ? route.fulfill({ status: 500 }) : route.continue(),
  );

  await drag(page, job(page, "B").getByTestId("queue-job-handle"), job(page, "A"));
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(titles).toHaveText(["A", "B"]);
});

test("the arrows move a job one place and the order stays after reloading", async ({ page }) => {
  const titles = await openQueue(page, ["A", "B", "C"]);

  let saved = queueSaved(page);
  await job(page, "A").getByTestId("queue-job-move-down").click();
  await expect(titles).toHaveText(["B", "A", "C"]);
  expect((await saved).status()).toBe(200);

  saved = queueSaved(page);
  await job(page, "C").getByTestId("queue-job-move-up").click();
  await expect(titles).toHaveText(["B", "C", "A"]);
  expect((await saved).status()).toBe(200);

  await page.reload();
  await expect(titles).toHaveText(["B", "C", "A"]);
});

test("the first job cannot move up and the last cannot move down", async ({ page }) => {
  await openQueue(page, ["A", "B", "C"]);

  await expect(job(page, "A").getByTestId("queue-job-move-up")).toHaveCount(0);
  await expect(job(page, "A").getByTestId("queue-job-move-down")).toHaveCount(1);
  await expect(job(page, "B").getByTestId("queue-job-move-up")).toHaveCount(1);
  await expect(job(page, "B").getByTestId("queue-job-move-down")).toHaveCount(1);
  await expect(job(page, "C").getByTestId("queue-job-move-up")).toHaveCount(1);
  await expect(job(page, "C").getByTestId("queue-job-move-down")).toHaveCount(0);
});

test("a move by arrow that could not be saved is taken back", async ({ page }) => {
  const titles = await openQueue(page, ["A", "B"]);
  await page.route("**/api/queue", (route) =>
    route.request().method() === "PUT" ? route.fulfill({ status: 500 }) : route.continue(),
  );

  await job(page, "A").getByTestId("queue-job-move-down").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(titles).toHaveText(["A", "B"]);
});
