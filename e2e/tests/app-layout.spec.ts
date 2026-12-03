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
async function queueByApi(page: Page, title: string, quantity: number) {
  const created = await page.request.post("/api/projects", { data: { title } });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const queued = await page.request.post(`/api/projects/${id}/jobs`, { data: { quantity } });
  expect(queued.status()).toBe(201);
}

async function expectNoHorizontalScroll(page: Page) {
  // A string, because the end-to-end project has no DOM types.
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);
}

const longTitle = "Articulated dragon with an extremely long name that keeps going and going";

test("no page scrolls sideways on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/sign-in");
  await expect(page.getByTestId("auth-form")).toBeVisible();
  await expectNoHorizontalScroll(page);

  await signUp(page);
  await queueByApi(page, longTitle, 2);
  await page.goto("/queue");
  await page.getByTestId("queue-job-start").first().click();
  await expect(page.getByTestId("queue-job-printing")).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.getByTestId("queue-job-finish").click();
  // The toast confirms the server saved it; leaving earlier would cancel the request.
  await expect(page.getByTestId("toast")).toBeVisible();
  await page.goto("/printed");
  await expect(page.getByTestId("printed-job")).toBeVisible();
  await expectNoHorizontalScroll(page);

  const idea = await page.request.post("/api/projects", { data: { title: longTitle } });
  expect(idea.status()).toBe(201);
  await page.goto("/ideas");
  await expect(page.getByTestId("idea-card").first()).toBeVisible();
  await expectNoHorizontalScroll(page);

  for (const path of ["/add", "/settings"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
});

test("the desktop sidebar stays in place while the content scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await signUp(page);
  await queueByApi(page, "Cable clip", 12);
  await page.goto("/queue");
  await expect(page.getByTestId("queue-job")).toHaveCount(12);
  const addButton = page.getByTestId("add-project");
  const top = async () => (await addButton.boundingBox())?.y;
  const before = await top();

  await page.mouse.wheel(0, 2000);
  await expect.poll(() => page.evaluate<number>("window.scrollY")).toBeGreaterThan(0);

  expect(await top()).toBe(before);
});

test("on a wide screen the content stands in the middle beside the sidebar, at most five ideas wide", async ({
  page,
}) => {
  await signUp(page);
  // One more idea than the most columns allowed, so an extra column would show.
  for (const index of [1, 2, 3, 4, 5, 6]) {
    const idea = await page.request.post("/api/projects", { data: { title: `Idea ${index}` } });
    expect(idea.status()).toBe(201);
  }

  const contentWidths: number[] = [];
  for (const screen of [
    { name: "16:9", width: 1920, height: 1080 },
    { name: "21:9", width: 3440, height: 1440 },
  ]) {
    await page.setViewportSize({ width: screen.width, height: screen.height });
    await page.goto("/ideas");
    await expect(page.getByTestId("idea-card")).toHaveCount(6);

    const sidebar = await page.getByRole("complementary").boundingBox();
    const content = await page.getByRole("main").boundingBox();
    if (sidebar === null || content === null) {
      throw new Error("The sidebar or the content has no size");
    }
    expect(sidebar.x, screen.name).toBe(0);
    const freeLeft = content.x - (sidebar.x + sidebar.width);
    const freeRight = screen.width - (content.x + content.width);
    expect(freeLeft, screen.name).toBeGreaterThan(0);
    expect(Math.abs(freeLeft - freeRight), screen.name).toBeLessThanOrEqual(1);
    contentWidths.push(content.width);

    const cardStarts = await Promise.all(
      (await page.getByTestId("idea-card").all()).map(
        async (card) => (await card.boundingBox())?.x,
      ),
    );
    expect(new Set(cardStarts).size, screen.name).toBe(5);
  }
  // The wider screen gets wider content, so the gap to the sidebar does not take all the room.
  expect(contentWidths[1]).toBeGreaterThan(contentWidths[0] ?? 0);
});

test("on an ultrawide screen the project form keeps to a readable width below the title", async ({
  page,
}) => {
  await page.setViewportSize({ width: 3440, height: 1440 });
  await signUp(page);
  await page.goto("/add");
  await page.getByTestId("add-mode-manual").click();

  const title = await page.getByRole("heading", { level: 1 }).boundingBox();
  const form = await page.getByTestId("project-form").boundingBox();
  if (title === null || form === null) {
    throw new Error("The title or the form has no size");
  }
  expect(form.width).toBeLessThanOrEqual(1100);
  expect(form.x).toBe(title.x);
});

test("on a wide screen the queue is one table whose rows line up", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signUp(page);
  await queueByApi(page, "Cable clip", 1);
  await queueByApi(page, longTitle, 2);
  await page.goto("/queue");
  await expect(page.getByTestId("queue-job")).toHaveCount(3);
  await expect(page.getByTestId("queue-header")).toBeVisible();

  const columnStarts = async (testId: string) =>
    Promise.all(
      (await page.getByTestId("queue-job").getByTestId(testId).all()).map(
        async (cell) => (await cell.boundingBox())?.x,
      ),
    );
  for (const testId of ["queue-job-handle", "queue-job-title", "queue-job-menu"]) {
    const starts = await columnStarts(testId);
    expect(new Set(starts).size, testId).toBe(1);
  }
});

test("on a phone the queue jobs are cards with their arrows showing", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);
  await queueByApi(page, longTitle, 3);
  await page.goto("/queue");
  await expect(page.getByTestId("queue-job")).toHaveCount(3);

  await expect(page.getByTestId("queue-header")).toBeHidden();
  const middle = page.getByTestId("queue-job").nth(1);
  await expect(middle.getByTestId("queue-job-move-up")).toHaveCSS("opacity", "1");
  await expect(middle.getByTestId("queue-job-move-down")).toHaveCSS("opacity", "1");
  await expectNoHorizontalScroll(page);
});

// The page loader only shows while data loads, so one response waits until the loader is measured.
async function holdResponses(page: Page, url: string): Promise<() => void> {
  const released = Promise.withResolvers<void>();
  await page.route(url, async (route) => {
    await released.promise;
    await route.continue();
  });
  return released.resolve;
}

async function expectInVerticalMiddle(page: Page, loader: Locator) {
  await expect(loader).toBeVisible();
  const box = await loader.boundingBox();
  const viewport = page.viewportSize();
  if (box === null || viewport === null) {
    throw new Error("The page loader or the viewport has no size");
  }
  expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThan(16);
}

const screens = [
  { name: "phone", width: 360, height: 740 },
  { name: "desktop", width: 1280, height: 720 },
];

for (const screen of screens) {
  test(`the page loader sits in the vertical middle of a ${screen.name} screen`, async ({
    page,
  }) => {
    // Without the rise-in motion the loader stands still where it ends up.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: screen.width, height: screen.height });
    await signUp(page);

    const releaseSettings = await holdResponses(page, "**/api/settings");
    await page.goto("/queue");
    await expectInVerticalMiddle(page, page.getByTestId("page-loading"));
    await expect(page.getByTestId("app-shell")).toHaveCount(0);
    releaseSettings();
    await expect(page.getByTestId("empty-state")).toBeVisible();

    const releaseIdeas = await holdResponses(page, "**/api/ideas");
    await page.goto("/ideas");
    const shell = page.getByTestId("app-shell");
    await expect(shell).toBeVisible();
    await expectInVerticalMiddle(page, shell.getByTestId("page-loading"));
    releaseIdeas();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
}
