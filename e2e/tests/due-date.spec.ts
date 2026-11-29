import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

// A due date ends at midnight where the user is, so the browser runs in a zone that is not UTC.
test.use({ timezoneId: "Europe/Berlin" });

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

// The queue is set up through the API; creating and queuing projects has its own tests.
async function queueByApi(
  page: Page,
  project: { title: string; minutes: number; dueDate: string | null },
) {
  const created = await page.request.post("/api/projects", {
    data: {
      title: project.title,
      plates: [{ estimatedMinutes: project.minutes, filamentGrams: 1 }],
      dueDate: project.dueDate,
    },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const queued = await page.request.post(`/api/projects/${id}/jobs`, { data: { quantity: 1 } });
  expect(queued.status()).toBe(201);
}

// Thursday evening in Berlin: the end of 3 December is four hours away, the end of the same day in
// UTC five.
const now = Date.parse("2026-12-03T20:00:00+01:00");
const minute = 60_000;

async function queueSample(page: Page) {
  await queueByApi(page, { title: "Shelf", minutes: 120, dueDate: "2026-12-03" });
  await queueByApi(page, { title: "Clip", minutes: 90, dueDate: "2026-12-03" });
  await queueByApi(page, { title: "Vase", minutes: 60, dueDate: "2026-12-03" });
  await queueByApi(page, { title: "Lamp", minutes: 30, dueDate: null });
}

function job(page: Page, title: string) {
  return page
    .getByTestId("queue-job")
    .filter({ has: page.getByTestId("queue-job-title").getByText(title, { exact: true }) });
}

async function expectFinish(page: Page, title: string, minutes: number, due: string | null) {
  const row = job(page, title);
  await expect(row.getByTestId("queue-job-finish-in")).toHaveAttribute(
    "data-minutes",
    String(minutes),
  );
  await expect(row.getByTestId("queue-job-finish-time")).toHaveAttribute(
    "datetime",
    new Date(now + minutes * minute).toISOString(),
  );
  if (due === null) {
    await expect(row.getByTestId("queue-job-due")).toHaveCount(0);
  } else {
    await expect(row.getByTestId("queue-job-due")).toHaveAttribute("data-due", due);
  }
}

test("a due date set in the project form is saved and can be cleared again", async ({ page }) => {
  await signUp(page);
  await page.getByTestId("add-project").click();
  await page.getByTestId("add-mode-manual").click();
  await page.getByTestId("project-title-input").fill("Shelf");
  await page.getByTestId("project-due-date-input").fill("2026-12-04");
  await page.getByTestId("project-save").click();
  await expect(page).toHaveURL(/\/ideas$/);

  await page.getByTestId("idea-menu").click();
  await page.getByTestId("idea-edit").click();
  await expect(page.getByTestId("project-due-date-input")).toHaveValue("2026-12-04");
  await page.getByTestId("project-due-date-clear").click();
  await page.getByTestId("project-save").click();
  await expect(page).toHaveURL(/\/ideas$/);

  await page.getByTestId("idea-menu").click();
  await page.getByTestId("idea-edit").click();
  await expect(page.getByTestId("project-title-input")).toHaveValue("Shelf");
  await expect(page.getByTestId("project-due-date-input")).toHaveValue("");
});

test("each job shows the printing until it is finished and whether that meets its due date", async ({
  page,
}) => {
  await signUp(page);
  await queueSample(page);
  await page.clock.setFixedTime(now);
  await page.goto("/queue");

  await expectFinish(page, "Shelf", 120, "fits");
  await expectFinish(page, "Clip", 210, "fits");
  // Half past midnight in Berlin is past the due day, though still before its end in UTC.
  await expectFinish(page, "Vase", 270, "late");
  await expectFinish(page, "Lamp", 300, null);

  // How far a print has got is not recorded, so a printing job still counts in full.
  await job(page, "Shelf").getByTestId("queue-job-start").click();
  await expect(job(page, "Shelf")).toHaveAttribute("data-status", "in_progress");
  await expectFinish(page, "Shelf", 120, "fits");
  await expectFinish(page, "Vase", 270, "late");
});

test("reordering the queue updates the printing until each job is finished and its hint", async ({
  page,
}) => {
  await signUp(page);
  await queueSample(page);
  await page.clock.setFixedTime(now);
  await page.goto("/queue");
  await expectFinish(page, "Vase", 270, "late");

  await job(page, "Vase").getByTestId("queue-job-menu").click();
  await page.getByTestId("queue-job-to-top").click();

  await expect(page.getByTestId("queue-job-title")).toHaveText(["Vase", "Shelf", "Clip", "Lamp"]);
  await expectFinish(page, "Vase", 60, "fits");
  await expectFinish(page, "Shelf", 180, "fits");
  await expectFinish(page, "Clip", 270, "late");
  await expectFinish(page, "Lamp", 300, null);
});

test("finish times and due hints fit on a phone without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);
  await queueSample(page);
  await page.clock.setFixedTime(now);
  await page.goto("/queue");
  await expect(page.getByTestId("queue-job-due")).toHaveCount(3);

  await job(page, "Clip").getByTestId("queue-job-start").click();
  await expect(job(page, "Clip")).toHaveAttribute("data-status", "in_progress");
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);
});
