import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

// Ideas are set up through the API, one after another, so their creation order is the order of
// the calls. Without minutes an idea has no plates and so no estimated print time.
async function createIdea(page: Page, title: string, minutes?: number[]): Promise<string> {
  const created = await page.request.post("/api/projects", {
    data: {
      title,
      plates: (minutes ?? []).map((estimatedMinutes) => ({ estimatedMinutes, filamentGrams: 10 })),
    },
  });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

async function createCollection(page: Page, name: string, ideaIds: string[]): Promise<string> {
  const created = await page.request.post("/api/collections", { data: { name } });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const moved = await page.request.post(`/api/collections/${id}/projects`, {
    data: { projectIds: ideaIds },
  });
  expect(moved.status()).toBe(204);
  return id;
}

function shownTitles(page: Page) {
  return page.getByTestId("idea-title");
}

function ideaLink(page: Page, title: string) {
  return page.getByTestId("idea-title").getByRole("link", { name: title, exact: true });
}

async function filterUpTo(page: Page, hours: number | "all") {
  await page.getByTestId(`time-filter-${hours}`).click();
  await expect(page.getByTestId(`time-filter-${hours}`).getByRole("radio")).toBeChecked();
}

async function sortBy(page: Page, sort: string) {
  await page.getByTestId("idea-sort").click();
  await page.getByTestId(`idea-sort-${sort}`).click();
  // The menu takes a moment to close, and a click on its trigger before then does not reopen it.
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(page.getByTestId("idea-sort")).toHaveAttribute("data-sort", sort);
}

async function expectNoHorizontalScroll(page: Page) {
  // A string, because the end-to-end project has no DOM types.
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);
}

test("a maximum print time shows the ideas that take at most that long", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Quick hook", [45]);
  await createIdea(page, "Exactly three hours", [60, 120]);
  await createIdea(page, "Just too long", [181]);
  await page.goto("/ideas");

  await filterUpTo(page, 3);

  await expect(shownTitles(page)).toHaveText(["Exactly three hours", "Quick hook"]);
});

test("an idea without an estimated print time only shows without a time filter", async ({
  page,
}) => {
  await signUp(page);
  await createIdea(page, "Unknown time");
  await createIdea(page, "Short one", [30]);
  await page.goto("/ideas");

  await filterUpTo(page, 8);
  await expect(shownTitles(page)).toHaveText(["Short one"]);

  await filterUpTo(page, "all");
  await expect(shownTitles(page)).toHaveText(["Short one", "Unknown time"]);
});

test("on Ideas the time filter also finds ideas in collections and lists all matches together", async ({
  page,
}) => {
  await signUp(page);
  const kept = await createIdea(page, "Figure base", [50]);
  await createIdea(page, "Loose clip", [20]);
  await createIdea(page, "Big vase", [400]);
  await createCollection(page, "Painting", [kept]);
  await page.goto("/ideas");
  await expect(page.getByTestId("collections-section")).toBeVisible();

  await filterUpTo(page, 1);

  await expect(shownTitles(page)).toHaveText(["Loose clip", "Figure base"]);
  await expect(page.getByTestId("collections-section")).toHaveCount(0);
  await expect(page.getByTestId("idea-fit-count")).toHaveAttribute("data-count", "2");
  await expect(page.getByTestId("idea-fit-count")).toHaveAttribute("data-total", "3");
});

test("on a collection's page the time filter narrows that collection's ideas", async ({ page }) => {
  await signUp(page);
  const short = await createIdea(page, "Short in collection", [60]);
  const long = await createIdea(page, "Long in collection", [300]);
  await createIdea(page, "Short loose", [60]);
  const collectionId = await createCollection(page, "Desk", [short, long]);
  await page.goto(`/ideas/collections/${collectionId}`);

  await filterUpTo(page, 2);

  await expect(shownTitles(page)).toHaveText(["Short in collection"]);
});

test("ideas sort by age, print time and title", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Clip", [60]);
  await createIdea(page, "Anchor", [240]);
  await createIdea(page, "Bracket", [30]);
  await page.goto("/ideas");
  await expect(page.getByTestId("idea-sort")).toHaveAttribute("data-sort", "newest");
  await expect(shownTitles(page)).toHaveText(["Bracket", "Anchor", "Clip"]);

  await sortBy(page, "oldest");
  await expect(shownTitles(page)).toHaveText(["Clip", "Anchor", "Bracket"]);

  await sortBy(page, "shortest");
  await expect(shownTitles(page)).toHaveText(["Bracket", "Clip", "Anchor"]);

  await sortBy(page, "longest");
  await expect(shownTitles(page)).toHaveText(["Anchor", "Clip", "Bracket"]);

  await sortBy(page, "title");
  await expect(shownTitles(page)).toHaveText(["Anchor", "Bracket", "Clip"]);

  await sortBy(page, "newest");
  await expect(shownTitles(page)).toHaveText(["Bracket", "Anchor", "Clip"]);
});

test("ideas without an estimated print time come last in both print time orders", async ({
  page,
}) => {
  await signUp(page);
  await createIdea(page, "Short", [30]);
  await createIdea(page, "Long", [300]);
  await createIdea(page, "No estimate");
  await page.goto("/ideas");

  await sortBy(page, "shortest");
  await expect(shownTitles(page)).toHaveText(["Short", "Long", "No estimate"]);

  await sortBy(page, "longest");
  await expect(shownTitles(page)).toHaveText(["Long", "Short", "No estimate"]);
});

test("when no idea fits, an empty state offers to show all ideas again", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Ninety minutes", [90]);
  await createIdea(page, "Five hours", [300]);
  await page.goto("/ideas");

  await filterUpTo(page, 1);

  await expect(page.getByTestId("idea-no-fit")).toBeVisible();
  await expect(page.getByTestId("idea-card")).toHaveCount(0);

  await page.getByTestId("idea-filter-clear").click();

  await expect(page.getByTestId("idea-no-fit")).toHaveCount(0);
  await expect(page.getByTestId("idea-card")).toHaveCount(2);
  await expect(page.getByTestId("time-filter-all").getByRole("radio")).toBeChecked();
});

test("the filter and sort stay while moving between Ideas, ideas and a collection", async ({
  page,
}) => {
  await signUp(page);
  const kept = await createIdea(page, "Kept short", [90]);
  await createIdea(page, "Loose short", [30]);
  await createIdea(page, "Loose long", [600]);
  const collectionId = await createCollection(page, "Shelf", [kept]);
  await page.goto("/ideas");
  await filterUpTo(page, 2);
  await sortBy(page, "longest");
  await expect(shownTitles(page)).toHaveText(["Kept short", "Loose short"]);

  await ideaLink(page, "Loose short").click();
  await page.getByTestId("project-back").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.getByTestId("time-filter-2").getByRole("radio")).toBeChecked();
  await expect(page.getByTestId("idea-sort")).toHaveAttribute("data-sort", "longest");
  await expect(shownTitles(page)).toHaveText(["Kept short", "Loose short"]);

  await ideaLink(page, "Kept short").click();
  await page.getByTestId("project-back").click();

  await expect(page).toHaveURL(new RegExp(`/ideas/collections/${collectionId}$`));
  await expect(page.getByTestId("time-filter-2").getByRole("radio")).toBeChecked();
  await expect(page.getByTestId("idea-sort")).toHaveAttribute("data-sort", "longest");
});

test("reloading the app shows all ideas newest first again", async ({ page }) => {
  await signUp(page);
  await createIdea(page, "Older long", [500]);
  await createIdea(page, "Newer short", [20]);
  await page.goto("/ideas");
  await filterUpTo(page, 1);
  await sortBy(page, "longest");
  await expect(shownTitles(page)).toHaveText(["Newer short"]);

  await page.reload();

  await expect(page.getByTestId("time-filter-all").getByRole("radio")).toBeChecked();
  await expect(page.getByTestId("idea-sort")).toHaveAttribute("data-sort", "newest");
  await expect(shownTitles(page)).toHaveText(["Newer short", "Older long"]);
});

test("the filter bar never makes a phone page scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signUp(page);
  const kept = await createIdea(page, "A rather long idea title for a narrow phone screen", [90]);
  await createIdea(page, "Loose short", [30]);
  const collectionId = await createCollection(page, "Phone shelf", [kept]);
  await page.goto("/ideas");
  await filterUpTo(page, 3);
  await sortBy(page, "shortest");

  await expect(shownTitles(page)).toHaveCount(2);
  await expectNoHorizontalScroll(page);

  await page.goto(`/ideas/collections/${collectionId}`);
  await filterUpTo(page, 3);
  await sortBy(page, "shortest");

  await expect(shownTitles(page)).toHaveCount(1);
  await expectNoHorizontalScroll(page);
});
