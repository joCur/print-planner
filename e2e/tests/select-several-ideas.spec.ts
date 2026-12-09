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
async function createIdea(page: Page, title: string, estimatedMinutes = 30): Promise<string> {
  const created = await page.request.post("/api/projects", {
    data: { title, plates: [{ estimatedMinutes, filamentGrams: 12 }] },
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

// Each idea's collection id, or null for a loose idea, by title.
async function collectionsOfIdeas(page: Page): Promise<Record<string, string | null>> {
  const response = await page.request.get("/api/ideas");
  expect(response.status()).toBe(200);
  const ideas = (await response.json()) as {
    title: string;
    collection: { id: string } | null;
  }[];
  return Object.fromEntries(ideas.map((idea) => [idea.title, idea.collection?.id ?? null]));
}

function ideaCard(page: Page, title: string) {
  return page.getByTestId("idea-card").filter({ has: page.getByText(title, { exact: true }) });
}

function collectionCard(page: Page, name: string) {
  return page.getByTestId("collection-card").filter({ has: page.getByText(name, { exact: true }) });
}

function collectionChoice(page: Page, collectionId: string) {
  return page
    .getByTestId("move-to-collection-sheet")
    .locator(`[data-testid="collection-choice"][data-collection-id="${collectionId}"]`);
}

async function select(page: Page, titles: string[]) {
  await page.getByTestId("idea-select").click();
  for (const title of titles) {
    await ideaCard(page, title).click();
  }
  await expect(page.getByTestId("selection-count")).toHaveAttribute(
    "data-count",
    String(titles.length),
  );
}

async function expectNoHorizontalScroll(page: Page) {
  // A string, because the end-to-end project has no DOM types.
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);
}

test("selected ideas move to a collection together", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Dragon");
  await createIdea(page, "Knight");
  await createIdea(page, "Cable clip");
  const figures = await createCollection(page, "Figures");
  await page.goto("/ideas");

  await select(page, ["Dragon", "Knight"]);
  await page.getByTestId("selection-move").click();
  await collectionChoice(page, figures).click();

  await expect(page.getByTestId("move-to-collection-sheet")).toBeHidden();
  await expect(page.getByTestId("selection-bar")).toBeHidden();
  await expect(page.getByTestId("toast")).toBeVisible();
  await expect(page.getByTestId("idea-card")).toHaveCount(1);
  await expect(ideaCard(page, "Cable clip")).toBeVisible();
  await expect(page.getByTestId("idea-select-toggle")).toHaveCount(0);
  await expect(collectionCard(page, "Figures").getByTestId("collection-count")).toHaveAttribute(
    "data-count",
    "2",
  );
  expect(await collectionsOfIdeas(page)).toEqual({
    Dragon: figures,
    Knight: figures,
    "Cable clip": null,
  });
});

test("selected ideas move into a collection created in the move sheet", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Dragon");
  await createIdea(page, "Knight");
  await createIdea(page, "Cable clip");
  await page.goto("/ideas");

  await select(page, ["Dragon", "Knight"]);
  await page.getByTestId("selection-move").click();
  const sheet = page.getByTestId("move-to-collection-sheet");
  await sheet.getByTestId("collection-name-input").fill("Gifts");
  await sheet.getByTestId("collection-name-save").click();

  await expect(sheet).toBeHidden();
  await expect(collectionCard(page, "Gifts").getByTestId("collection-count")).toHaveAttribute(
    "data-count",
    "2",
  );
  await collectionCard(page, "Gifts").click();
  await expect(page.getByTestId("collection-title")).toHaveText("Gifts");
  await expect(page.getByTestId("idea-card")).toHaveCount(2);
  await expect(ideaCard(page, "Dragon")).toBeVisible();
  await expect(ideaCard(page, "Knight")).toBeVisible();
});

test("selected ideas are taken out of their collection on its page", async ({ page }) => {
  await signUp(page);
  const ids = [
    await createIdea(page, "Dragon"),
    await createIdea(page, "Knight"),
    await createIdea(page, "Elf"),
  ];
  const figures = await createCollection(page, "Figures", ids);
  await page.goto(`/ideas/collections/${figures}`);

  await select(page, ["Dragon", "Knight"]);
  await page.getByTestId("selection-move").click();
  await expect(collectionChoice(page, figures)).toHaveAttribute("aria-current", "true");
  await page.getByTestId("collection-choice-none").click();

  await expect(page.getByTestId("idea-card")).toHaveCount(1);
  await expect(ideaCard(page, "Elf")).toBeVisible();
  await page.getByTestId("collection-back").click();
  await expect(ideaCard(page, "Dragon")).toBeVisible();
  await expect(ideaCard(page, "Knight")).toBeVisible();
  await expect(collectionCard(page, "Figures").getByTestId("collection-count")).toHaveAttribute(
    "data-count",
    "1",
  );
});

test("undoing a move puts every idea back where it was", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Cable clip", 30);
  const dragon = await createIdea(page, "Dragon", 60);
  await createIdea(page, "Castle", 300);
  const figures = await createCollection(page, "Figures", [dragon]);
  const gifts = await createCollection(page, "Gifts");
  await page.goto("/ideas");
  await page.getByTestId("time-filter-2").click();
  await expect(page.getByTestId("idea-card")).toHaveCount(2);

  await select(page, ["Cable clip", "Dragon"]);
  await page.getByTestId("selection-move").click();
  await collectionChoice(page, gifts).click();
  await expect(page.getByTestId("toast")).toBeVisible();
  expect(await collectionsOfIdeas(page)).toEqual({
    "Cable clip": gifts,
    Dragon: gifts,
    Castle: null,
  });
  await page.getByTestId("toast-undo").click();

  await expect
    .poll(() => collectionsOfIdeas(page))
    .toEqual({ "Cable clip": null, Dragon: figures, Castle: null });
  await page.getByTestId("time-filter-all").click();
  await expect(collectionCard(page, "Figures").getByTestId("collection-count")).toHaveAttribute(
    "data-count",
    "1",
  );
  await expect(collectionCard(page, "Gifts").getByTestId("collection-count")).toHaveAttribute(
    "data-count",
    "0",
  );
  await expect(ideaCard(page, "Cable clip")).toBeVisible();
});

test("a click on a card while selecting selects it instead of opening it", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Dragon");
  await page.goto("/ideas");
  await page.getByTestId("idea-select").click();

  await ideaCard(page, "Dragon").click();
  await expect(ideaCard(page, "Dragon")).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("selection-count")).toHaveAttribute("data-count", "1");
  await expect(page).toHaveURL(/\/ideas$/);

  await ideaCard(page, "Dragon").click();
  await expect(ideaCard(page, "Dragon")).not.toHaveAttribute("data-selected");
  await expect(page.getByTestId("selection-count")).toHaveAttribute("data-count", "0");
  await expect(page.getByTestId("selection-move")).toBeDisabled();
  await expect(page).toHaveURL(/\/ideas$/);
});

test("ending selection keeps every idea where it was", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Dragon");
  await createIdea(page, "Knight");
  await page.goto("/ideas");

  await select(page, ["Dragon", "Knight"]);
  await page.getByTestId("selection-end").click();
  await expect(page.getByTestId("selection-bar")).toBeHidden();
  await expect(page.locator("[data-testid='idea-card'][data-selected]")).toHaveCount(0);

  await select(page, ["Dragon"]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("selection-bar")).toBeHidden();
  await expect(page.locator("[data-testid='idea-card'][data-selected]")).toHaveCount(0);

  expect(await collectionsOfIdeas(page)).toEqual({ Dragon: null, Knight: null });
  await ideaCard(page, "Dragon").getByTestId("project-link").click();
  await expect(page.getByTestId("project-page")).toBeVisible();
});

test("an idea hidden by a shorter print time leaves the selection", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Dragon", 60);
  await createIdea(page, "Castle", 300);
  const figures = await createCollection(page, "Figures");
  await page.goto("/ideas");

  await select(page, ["Dragon", "Castle"]);
  await page.getByTestId("time-filter-2").click();
  await expect(page.getByTestId("selection-count")).toHaveAttribute("data-count", "1");
  await page.getByTestId("selection-move").click();
  await collectionChoice(page, figures).click();

  await expect(page.getByTestId("toast")).toBeVisible();
  expect(await collectionsOfIdeas(page)).toEqual({ Dragon: figures, Castle: null });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test("a long press on a card starts selecting in place of the tab bar", async ({ page }) => {
    await signUp(page);
    await createIdea(page, "Articulated dragon with an extremely long name that keeps going");
    await createIdea(page, "Cable clip");
    await page.goto("/ideas");
    const card = ideaCard(page, "Cable clip");
    const box = await card.boundingBox();
    if (box === null) {
      throw new Error("The card has no box to press");
    }

    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });
    await expect(page.getByTestId("selection-bar")).toBeVisible();
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    await expect(card).toHaveAttribute("data-selected", "true");
    await expect(page.getByTestId("selection-count")).toHaveAttribute("data-count", "1");
    await expect(page).toHaveURL(/\/ideas$/);
    const tabBar = await page.getByRole("navigation").boundingBox();
    if (tabBar === null) {
      throw new Error("The tab bar has no box");
    }
    const onTop = await page.evaluate<boolean>(
      `document.elementFromPoint(${tabBar.x + tabBar.width / 2}, ${tabBar.y + tabBar.height / 2})?.closest("[data-testid='selection-bar']") !== null`,
    );
    expect(onTop).toBe(true);
    await expectNoHorizontalScroll(page);
  });
});
