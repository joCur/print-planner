import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

// Projects and their jobs are set up through the API; creating, queuing and finishing have their
// own tests.
async function createByApi(page: Page, project: Record<string, unknown>): Promise<string> {
  const created = await page.request.post("/api/projects", { data: project });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  return id;
}

async function queueByApi(page: Page, projectId: string, quantity: number): Promise<string[]> {
  const queued = await page.request.post(`/api/projects/${projectId}/jobs`, {
    data: { quantity },
  });
  expect(queued.status()).toBe(201);
  return ((await queued.json()) as { id: string }[]).map((job) => job.id);
}

async function setStatusByApi(page: Page, jobId: string | undefined, status: string) {
  if (jobId === undefined) {
    throw new Error("The test set up fewer jobs than it uses");
  }
  const changed = await page.request.patch(`/api/jobs/${jobId}`, { data: { status } });
  expect(changed.status()).toBe(200);
}

async function expectNoHorizontalScroll(page: Page) {
  // A string, because the end-to-end project has no DOM types.
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);
}

function projectUrl(id: string): RegExp {
  return new RegExp(`/projects/${id}$`);
}

// Just inside the card's rounded top left corner, away from its title and its buttons.
const cardCorner = { position: { x: 14, y: 14 } };

test("a card opens its project's page from Ideas, the queue and Printed", async ({ page }) => {
  await signUp(page);
  const idea = await createByApi(page, { title: "Cable clip" });
  const queued = await createByApi(page, { title: "Desk organiser" });
  await queueByApi(page, queued, 1);
  const printed = await createByApi(page, { title: "Lamp shade" });
  const [done] = await queueByApi(page, printed, 1);
  await setStatusByApi(page, done, "done");

  await page.goto("/ideas");
  await page.getByTestId("idea-card").click(cardCorner);
  await expect(page).toHaveURL(projectUrl(idea));
  await expect(page.getByTestId("project-title")).toHaveText("Cable clip");

  await page.goto("/queue");
  await expect(page.getByTestId("queue-header")).toBeVisible();
  await page.getByTestId("queue-job").click(cardCorner);
  await expect(page).toHaveURL(projectUrl(queued));
  await expect(page.getByTestId("project-title")).toHaveText("Desk organiser");

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/queue");
  await expect(page.getByTestId("queue-header")).toBeHidden();
  await page.getByTestId("queue-job").click(cardCorner);
  await expect(page).toHaveURL(projectUrl(queued));

  await page.goto("/printed");
  await page.getByTestId("printed-job").click(cardCorner);
  await expect(page).toHaveURL(projectUrl(printed));
  await expect(page.getByTestId("project-title")).toHaveText("Lamp shade");
});

test("the buttons on a card do their own action instead of opening the project", async ({
  page,
}) => {
  await signUp(page);
  await createByApi(page, { title: "Cable clip" });
  const queued = await createByApi(page, { title: "Desk organiser" });
  await queueByApi(page, queued, 1);
  const printed = await createByApi(page, { title: "Lamp shade" });
  const [done] = await queueByApi(page, printed, 1);
  await setStatusByApi(page, done, "done");

  await page.goto("/ideas");
  await page.getByTestId("idea-queue").click();
  await expect(page.getByTestId("queue-sheet")).toBeVisible();
  await expect(page).toHaveURL(/\/ideas$/);

  await page.goto("/queue");
  await page.getByTestId("queue-job-start").click();
  await expect(page.getByTestId("queue-job")).toHaveAttribute("data-status", "in_progress");
  await expect(page).toHaveURL(/\/queue$/);

  await page.goto("/printed");
  await page.getByTestId("printed-job-print-again").click();
  await expect(page.getByTestId("printed-job-print-again")).toHaveAttribute("data-queued", "true");
  await expect(page).toHaveURL(/\/printed$/);
});

test("a project's page shows its plates, filaments, notes and every job", async ({ page }) => {
  await signUp(page);
  const other = await createByApi(page, { title: "Cable clip" });
  await queueByApi(page, other, 1);
  const id = await createByApi(page, {
    title: "Desk organiser",
    notes: "Print the drawers first.",
    plates: [
      { estimatedMinutes: 95, filamentGrams: 41 },
      { estimatedMinutes: 20, filamentGrams: 8 },
    ],
    filaments: [{ type: "PLA", color: "#ffd60a", grams: 49 }],
  });
  const [printing, , done] = await queueByApi(page, id, 3);
  await setStatusByApi(page, printing, "in_progress");
  await setStatusByApi(page, done, "done");

  await page.goto(`/projects/${id}`);

  await expect(page.getByTestId("project-title")).toHaveText("Desk organiser");
  await expect(page.getByTestId("project-chip-printing")).toBeVisible();
  await expect(page.getByTestId("project-chip-waiting")).toHaveAttribute("data-count", "1");
  await expect(page.getByTestId("project-chip-printed")).toHaveAttribute("data-count", "1");
  await expect(page.getByTestId("project-chip-idea")).toHaveCount(0);

  const plates = page.getByTestId("project-plate");
  await expect(plates).toHaveCount(2);
  await expect(plates.nth(0)).toHaveAttribute("data-minutes", "95");
  await expect(plates.nth(0)).toHaveAttribute("data-grams", "41");
  await expect(plates.nth(1)).toHaveAttribute("data-minutes", "20");
  await expect(plates.nth(1)).toHaveAttribute("data-grams", "8");
  const total = page.getByTestId("project-plates-total");
  await expect(total).toHaveAttribute("data-total-minutes", "115");
  await expect(total).toHaveAttribute("data-total-grams", "49");

  const filament = page.getByTestId("project-filament");
  await expect(filament.getByTestId("project-filament-type")).toHaveText("PLA");
  await expect(filament.getByTestId("project-filament-color")).toHaveText("#ffd60a");
  await expect(filament).toHaveAttribute("data-grams", "49");

  await expect(page.getByTestId("project-notes")).toHaveText("Print the drawers first.");

  const jobs = page.getByTestId("project-job");
  await expect(jobs).toHaveCount(3);
  await expect(jobs.nth(0)).toHaveAttribute("data-status", "in_progress");
  await expect(jobs.nth(0)).toHaveAttribute("data-place", "2");
  await expect(jobs.nth(0).getByTestId("project-job-printing")).toBeVisible();
  await expect(jobs.nth(1)).toHaveAttribute("data-status", "queued");
  await expect(jobs.nth(1)).toHaveAttribute("data-place", "3");
  await expect(jobs.nth(2)).toHaveAttribute("data-status", "done");
  await expect(jobs.nth(2).getByTestId("project-job-completed")).toHaveAttribute(
    "datetime",
    /^\d{4}-\d{2}-\d{2}T/,
  );

  await page.getByTestId("project-back").click();
  await expect(page).toHaveURL(/\/queue$/);
});

test("editing from a project's page returns to it, after saving with the changes", async ({
  page,
}) => {
  await signUp(page);
  const id = await createByApi(page, { title: "Cable clip" });
  await page.goto(`/projects/${id}`);

  await page.getByTestId("project-add-note").click();
  await expect(page.getByTestId("project-title-input")).toHaveValue("Cable clip");
  await page.getByTestId("project-notes-input").fill("Use the matte sheet.");
  await page.getByTestId("project-save").click();
  await expect(page).toHaveURL(projectUrl(id));
  await expect(page.getByTestId("project-notes")).toHaveText("Use the matte sheet.");

  await page.getByTestId("project-edit").click();
  await page.getByTestId("project-form-cancel").click();
  await expect(page).toHaveURL(projectUrl(id));

  await page.getByTestId("project-edit").click();
  await page.getByTestId("project-title-input").fill("Cable clip, double");
  await page.getByTestId("project-save").click();
  await expect(page).toHaveURL(projectUrl(id));
  await expect(page.getByTestId("project-title")).toHaveText("Cable clip, double");
});

test("queuing from an idea's page lists the new jobs and offers to queue again", async ({
  page,
}) => {
  await signUp(page);
  const id = await createByApi(page, { title: "Cable clip" });
  await page.goto(`/projects/${id}`);
  await expect(page.getByTestId("project-chip-idea")).toBeVisible();
  await expect(page.getByTestId("project-job")).toHaveCount(0);
  await expect(page.getByTestId("project-queue")).toHaveAttribute("data-again", "false");

  await page.getByTestId("project-queue").click();
  await page.getByTestId("queue-increase").click();
  await page.getByTestId("queue-confirm").click();

  const jobs = page.getByTestId("project-job");
  await expect(jobs).toHaveCount(2);
  for (const job of await jobs.all()) {
    await expect(job).toHaveAttribute("data-status", "queued");
  }
  await expect(page.getByTestId("project-chip-idea")).toHaveCount(0);
  await expect(page.getByTestId("project-queue")).toHaveAttribute("data-again", "true");
});

test("a project with a link offers it in a new tab, one without a link does not", async ({
  page,
}) => {
  await signUp(page);
  const imported = await page.request.post("/api/imports", {
    data: {
      url: "https://makerworld.com/en/models/1000016-stormlight-archive-bookmark",
      profileIds: ["977265"],
    },
  });
  expect(imported.status()).toBe(201);
  const [{ id: importedId }] = (await imported.json()) as [{ id: string }];
  const linked = await createByApi(page, {
    title: "Cable clip",
    link: "https://example.com/models/cable-clip",
  });
  const unlinked = await createByApi(page, { title: "Desk organiser" });

  await page.goto(`/projects/${importedId}`);
  const makerWorld = page.getByTestId("project-open-link");
  await expect(makerWorld).toHaveAttribute("href", /^https:\/\/makerworld\.com\/.*1000016/);
  await expect(makerWorld).toHaveAttribute("target", "_blank");

  await page.goto(`/projects/${linked}`);
  const link = page.getByTestId("project-open-link");
  await expect(link).toHaveAttribute("href", "https://example.com/models/cable-clip");
  await expect(link).toHaveAttribute("target", "_blank");

  await page.goto(`/projects/${unlinked}`);
  await expect(page.getByTestId("project-title")).toBeVisible();
  await expect(page.getByTestId("project-open-link")).toHaveCount(0);
});

test("a project deleted from its page is gone from its area, also after reloading", async ({
  page,
}) => {
  await signUp(page);
  const kept = await createByApi(page, { title: "Cable clip" });
  await queueByApi(page, kept, 1);
  const deleted = await createByApi(page, { title: "Desk organiser" });
  await queueByApi(page, deleted, 2);
  await page.goto(`/projects/${deleted}`);

  await page.getByTestId("project-menu").click();
  await page.getByTestId("project-delete").click();
  await page.getByTestId("delete-project-confirm").click();

  await expect(page).toHaveURL(/\/queue$/);
  const titles = page.getByTestId("queue-job-title");
  await expect(titles).toHaveText(["Cable clip"]);
  await page.reload();
  await expect(titles).toHaveText(["Cable clip"]);
});

test("the address of a project that is not there leads back to Ideas", async ({
  page,
  browser,
}) => {
  const owner = await browser.newContext();
  const ownerPage = await owner.newPage();
  await signUp(ownerPage);
  const someoneElses = await createByApi(ownerPage, { title: "Not yours" });
  await owner.close();
  await signUp(page);

  for (const id of [someoneElses, randomUUID()]) {
    await page.goto(`/projects/${id}`);
    await expect(page.getByTestId("project-not-found")).toBeVisible();
    await expect(page.getByTestId("project-title")).toHaveCount(0);
  }
  await page.getByTestId("project-not-found-ideas").click();
  await expect(page).toHaveURL(/\/ideas$/);
});

test("a full project page does not scroll sideways on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);
  const id = await createByApi(page, {
    title: "Articulated dragon with an extremely long name that keeps going and going",
    notes:
      "A note with a very long unbroken address https://example.com/a/really/long/path/that/never/ends/at/all",
    link: "https://example.com/models/dragon",
    plates: [
      { estimatedMinutes: 760, filamentGrams: 1234 },
      { estimatedMinutes: 45, filamentGrams: 12 },
    ],
    filaments: [
      { type: "PLA Silk Dual Colour Rainbow Edition", color: "#3a7d44", grams: 900 },
      { type: "PETG", color: "#f2f2f2", grams: 346 },
    ],
  });
  const [printing, , done] = await queueByApi(page, id, 3);
  await setStatusByApi(page, printing, "in_progress");
  await setStatusByApi(page, done, "done");

  await page.goto(`/projects/${id}`);
  await expect(page.getByTestId("project-job")).toHaveCount(3);
  await expectNoHorizontalScroll(page);
});
