import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

// Ideas and collections are set up through the API; creating them in the app has its own tests.
async function createIdea(page: Page, title: string): Promise<string> {
  const created = await page.request.post("/api/projects", {
    data: { title, plates: [{ estimatedMinutes: 30, filamentGrams: 12 }] },
  });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

async function createCollection(page: Page, name: string, ideaIds: string[] = []) {
  const created = await page.request.post("/api/collections", { data: { name } });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  if (ideaIds.length > 0) {
    const moved = await page.request.post(`/api/collections/${id}/projects`, {
      data: { projectIds: ideaIds },
    });
    expect(moved.status()).toBe(204);
  }
  return id;
}

function ideaCard(page: Page, title: string) {
  return page.getByTestId("idea-card").filter({ has: page.getByText(title, { exact: true }) });
}

function collectionCard(page: Page, name: string) {
  return page.getByTestId("collection-card").filter({ has: page.getByText(name, { exact: true }) });
}

async function expectNoHorizontalScroll(page: Page) {
  // A string, because the end-to-end project has no DOM types.
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);
}

test("Ideas look as before without collections", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Cable clip");

  await page.goto("/ideas");

  await expect(ideaCard(page, "Cable clip")).toBeVisible();
  await expect(page.getByTestId("collections-section")).toHaveCount(0);
  await expect(page.getByTestId("collection-card")).toHaveCount(0);
});

test("a new collection opens empty, and the ideas chosen there move into it", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Dragon");
  await createIdea(page, "Knight");
  await createIdea(page, "Cable clip");
  await page.goto("/ideas");

  await page.getByTestId("collection-new").click();
  await page.getByTestId("collection-name-input").fill("Figures to paint");
  await page.getByTestId("collection-name-save").click();

  await expect(page.getByTestId("collection-title")).toHaveText("Figures to paint");
  await expect(page.getByTestId("collection-empty")).toBeVisible();

  await page.getByTestId("collection-add-ideas").click();
  const picker = page.getByTestId("add-ideas-sheet");
  await expect(picker.getByTestId("idea-picker-option")).toHaveCount(3);
  await picker.getByTestId("idea-picker-option").filter({ hasText: "Dragon" }).click();
  await picker.getByTestId("idea-picker-option").filter({ hasText: "Knight" }).click();
  await picker.getByTestId("idea-picker-confirm").click();

  await expect(picker).toBeHidden();
  await expect(page.getByTestId("idea-card")).toHaveCount(2);
  await expect(ideaCard(page, "Dragon")).toBeVisible();
  await expect(ideaCard(page, "Knight")).toBeVisible();

  await page.getByTestId("collection-back").click();
  await expect(
    collectionCard(page, "Figures to paint").getByTestId("collection-count"),
  ).toHaveAttribute("data-count", "2");
  await expect(page.getByTestId("idea-card")).toHaveCount(1);
  await expect(ideaCard(page, "Cable clip")).toBeVisible();
});

test("an idea moves into a collection created from its menu", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Dragon");
  await createIdea(page, "Cable clip");
  await page.goto("/ideas");

  await ideaCard(page, "Dragon").getByTestId("idea-menu").click();
  await page.getByTestId("idea-move").click();
  const sheet = page.getByTestId("move-to-collection-sheet");
  await sheet.getByTestId("collection-name-input").fill("Figures");
  await sheet.getByTestId("collection-name-save").click();

  await expect(sheet).toBeHidden();
  await expect(page.getByTestId("toast")).toBeVisible();
  await expect(collectionCard(page, "Figures")).toBeVisible();
  await expect(page.getByTestId("idea-card")).toHaveCount(1);
  await expect(ideaCard(page, "Cable clip")).toBeVisible();

  await collectionCard(page, "Figures").click();
  await expect(page.getByTestId("collection-title")).toHaveText("Figures");
  await expect(page.getByTestId("idea-card")).toHaveCount(1);
  await expect(ideaCard(page, "Dragon")).toBeVisible();
});

test("an idea moves on to another collection and out of collections from its menu", async ({
  page,
}) => {
  await signUp(page);
  const dragon = await createIdea(page, "Dragon");
  await createCollection(page, "Figures", [dragon]);
  const gifts = await createCollection(page, "Gifts");
  await page.goto("/ideas");
  await collectionCard(page, "Figures").click();

  await ideaCard(page, "Dragon").getByTestId("idea-menu").click();
  await page.getByTestId("idea-move").click();
  await page.locator(`[data-testid="collection-choice"][data-collection-id="${gifts}"]`).click();

  await expect(page.getByTestId("collection-empty")).toBeVisible();
  await page.goto(`/ideas/collections/${gifts}`);
  await expect(ideaCard(page, "Dragon")).toBeVisible();

  await ideaCard(page, "Dragon").getByTestId("idea-menu").click();
  await page.getByTestId("idea-move").click();
  await page.getByTestId("collection-choice-none").click();

  await expect(page.getByTestId("collection-empty")).toBeVisible();
  await page.getByTestId("collection-back").click();
  await expect(ideaCard(page, "Dragon")).toBeVisible();
  for (const name of ["Figures", "Gifts"]) {
    await expect(collectionCard(page, name).getByTestId("collection-count")).toHaveAttribute(
      "data-count",
      "0",
    );
  }
});

test("a collection's card shows the covers of its four newest ideas and how many it holds", async ({
  page,
}) => {
  await signUp(page);
  const ids: string[] = [];
  for (const title of ["One", "Two", "Three", "Four", "Five", "Six"]) {
    ids.push(await createIdea(page, title));
  }
  await createCollection(page, "Figures", ids);

  await page.goto("/ideas");

  const card = collectionCard(page, "Figures");
  await expect(card.getByTestId("collection-count")).toHaveAttribute("data-count", "6");
  const tiles = card.getByTestId("collection-preview-tile");
  await expect(tiles).toHaveCount(4);
  const newestFirst = ids.slice(2).reverse();
  for (const [index, id] of newestFirst.entries()) {
    await expect(tiles.nth(index)).toHaveAttribute("data-project-id", id);
  }
});

test("a name another collection has is refused", async ({ page }) => {
  await signUp(page);
  await createCollection(page, "Figures");
  await page.goto("/ideas");

  await page.getByTestId("collection-new").click();
  await page.getByTestId("collection-name-input").fill(" figures ");
  await page.getByTestId("collection-name-save").click();

  await expect(page.getByTestId("collection-name-error")).toHaveAttribute(
    "data-reason",
    "name_taken",
  );
  await expect(page.getByTestId("collection-name-sheet")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("collection-card")).toHaveCount(1);
});

test("an idea queued from its collection leaves the collection and Ideas", async ({ page }) => {
  await signUp(page);
  const dragon = await createIdea(page, "Dragon");
  const figures = await createCollection(page, "Figures", [dragon]);
  await page.goto(`/ideas/collections/${figures}`);

  await ideaCard(page, "Dragon").getByTestId("idea-queue").click();
  await page.getByTestId("queue-confirm").click();

  await expect(page.getByTestId("collection-empty")).toBeVisible();
  await page.getByTestId("collection-back").click();
  await expect(collectionCard(page, "Figures").getByTestId("collection-count")).toHaveAttribute(
    "data-count",
    "0",
  );
  await expect(page.getByTestId("idea-card")).toHaveCount(0);
  await page.goto("/queue");
  await expect(page.getByTestId("queue-job")).toHaveCount(1);
});

test("the page of an idea in a collection leads back to the collection", async ({ page }) => {
  await signUp(page);
  const dragon = await createIdea(page, "Dragon");
  const figures = await createCollection(page, "Figures", [dragon]);
  await page.goto(`/ideas/collections/${figures}`);

  await ideaCard(page, "Dragon").getByTestId("project-link").click();
  await expect(page.getByTestId("project-page")).toBeVisible();
  await page.getByTestId("project-back").click();

  await expect(page.getByTestId("collection-page")).toHaveAttribute("data-collection-id", figures);
});

test("a renamed collection shows its new name, and a deleted one gives its ideas back", async ({
  page,
}) => {
  await signUp(page);
  const dragon = await createIdea(page, "Dragon");
  const knight = await createIdea(page, "Knight");
  const figures = await createCollection(page, "Figures", [dragon, knight]);
  await page.goto(`/ideas/collections/${figures}`);

  await page.getByTestId("collection-menu").click();
  await page.getByTestId("collection-rename").click();
  await page.getByTestId("collection-name-input").fill("Figures to paint");
  await page.getByTestId("collection-name-save").click();

  await expect(page.getByTestId("collection-title")).toHaveText("Figures to paint");
  await page.getByTestId("collection-back").click();
  await expect(collectionCard(page, "Figures to paint")).toBeVisible();
  await expect(collectionCard(page, "Figures")).toHaveCount(0);

  await collectionCard(page, "Figures to paint").click();
  await page.getByTestId("collection-menu").click();
  await page.getByTestId("collection-delete").click();
  await page.getByTestId("delete-collection-confirm").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.getByTestId("collection-card")).toHaveCount(0);
  await expect(ideaCard(page, "Dragon")).toBeVisible();
  await expect(ideaCard(page, "Knight")).toBeVisible();
});

test("collections do not scroll sideways on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);
  const longTitle = "Articulated dragon with an extremely long name that keeps going and going";
  // As long as a collection name may be.
  const longName = "Figures to paint with a long name that keeps going and going";
  const dragon = await createIdea(page, longTitle);
  await createIdea(page, `${longTitle} too`);
  const figures = await createCollection(page, longName, [dragon]);

  await page.goto("/ideas");
  await expect(page.getByTestId("collection-card")).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.getByTestId("idea-menu").click();
  await page.getByTestId("idea-move").click();
  await expect(page.getByTestId("move-to-collection-sheet")).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.keyboard.press("Escape");

  await page.goto(`/ideas/collections/${figures}`);
  await expect(page.getByTestId("collection-title")).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.getByTestId("collection-add-ideas").click();
  await expect(page.getByTestId("idea-picker-option")).toHaveCount(1);
  await expectNoHorizontalScroll(page);
});
