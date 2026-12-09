import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

const keychain = "https://makerworld.com/en/models/1000010-i-love-malta-keychain";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

// Collections are set up through the API; creating them in the app has its own tests.
async function createCollection(page: Page, name: string): Promise<string> {
  const created = await page.request.post("/api/collections", { data: { name } });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

async function expectNoHorizontalScroll(page: Page) {
  // A string, because the end-to-end project has no DOM types.
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);
}

function ideaCard(page: Page, title: string) {
  return page.getByTestId("idea-card").filter({ has: page.getByText(title, { exact: true }) });
}

test("with Queue as the import destination, two profiles imported from a collection's page become ideas in that collection", async ({
  page,
}) => {
  await signUp(page);
  const settings = await page.request.put("/api/settings", {
    data: { language: null, importDestination: "queue" },
  });
  expect(settings.status()).toBe(200);
  await createCollection(page, "Tools");
  const keychains = await createCollection(page, "Keychains");
  await page.goto(`/ideas/collections/${keychains}`);

  await page.getByTestId("add-project").click();

  await expect(page).toHaveURL(new RegExp(`/add\\?collection=${keychains}$`));
  await expect(page.getByTestId("add-collection-trigger")).toHaveAttribute(
    "data-collection-id",
    keychains,
  );
  await page.getByTestId("import-url-input").fill(keychain);
  await page.getByTestId("import-load").click();
  const profiles = page.getByTestId("import-profile");
  await expect(profiles).toHaveCount(3);
  await profiles.nth(0).click();
  await profiles.nth(1).click();
  await page.getByTestId("import-confirm").click();

  await expect(page).toHaveURL(new RegExp(`/ideas/collections/${keychains}$`));
  await expect(page.getByTestId("idea-card")).toHaveCount(2);
  await expect(page.locator('[data-testid="idea-card"][data-highlighted="true"]')).toHaveCount(2);
  const queue = await page.request.get("/api/queue");
  expect(await queue.json()).toEqual([]);
});

test("on a phone, projects saved by hand one after another from a collection's page land in it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);
  const longName = "Figures to paint for the long winter evening with my friends";
  expect(longName).toHaveLength(60);
  const figures = await createCollection(page, longName);
  await page.goto(`/ideas/collections/${figures}`);

  await page.getByTestId("add-project-phone").click();

  const choice = page.getByTestId("add-collection-trigger");
  await expect(choice).toHaveAttribute("data-collection-id", figures);
  await expectNoHorizontalScroll(page);
  await page.getByTestId("add-mode-manual").click();
  await page.getByTestId("project-title-input").fill("Dragon");
  await page.getByTestId("project-save-another").click();

  await expect(page.getByTestId("add-saved-notice")).toBeVisible();
  await expect(page.getByTestId("project-title-input")).toHaveValue("");
  await expect(choice).toHaveAttribute("data-collection-id", figures);
  await expectNoHorizontalScroll(page);
  await page.getByTestId("project-title-input").fill("Knight");
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(new RegExp(`/ideas/collections/${figures}$`));
  await expect(page.getByTestId("idea-card")).toHaveCount(2);
  await expect(ideaCard(page, "Dragon")).toHaveAttribute("data-highlighted", "true");
  await expect(ideaCard(page, "Knight")).toHaveAttribute("data-highlighted", "true");
  await page.getByTestId("collection-back").click();
  await expect(page.getByTestId("collection-count")).toHaveAttribute("data-count", "2");
  await expect(page.getByTestId("idea-card")).toHaveCount(0);
});

test("a project added with no collection chosen, or from Ideas, is a loose idea", async ({
  page,
}) => {
  await signUp(page);
  const figures = await createCollection(page, "Figures");
  await page.goto(`/ideas/collections/${figures}`);
  await page.getByTestId("add-project").click();
  await expect(page.getByTestId("add-collection-trigger")).toHaveAttribute(
    "data-collection-id",
    figures,
  );

  await page.getByTestId("add-collection-trigger").click();
  await page.getByTestId("add-collection-none").click();
  await expect(page.getByTestId("add-collection-trigger")).not.toHaveAttribute(
    "data-collection-id",
  );
  await page.getByTestId("add-mode-manual").click();
  await page.getByTestId("project-title-input").fill("Cable clip");
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(ideaCard(page, "Cable clip")).toBeVisible();
  await expect(page.getByTestId("collection-count")).toHaveAttribute("data-count", "0");

  await page.getByTestId("add-project").click();
  await expect(page).toHaveURL(/\/add$/);
  await expect(page.getByTestId("add-collection-trigger")).not.toHaveAttribute(
    "data-collection-id",
  );
  await page.getByTestId("add-mode-manual").click();
  await page.getByTestId("project-title-input").fill("Desk organiser");
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.getByTestId("idea-card")).toHaveCount(2);
  await expect(page.getByTestId("collection-count")).toHaveAttribute("data-count", "0");
});

test("the add page offers no collection to choose to a user without collections", async ({
  page,
}) => {
  await signUp(page);

  await page.getByTestId("add-project").click();

  await expect(page.getByTestId("import-url-input")).toBeVisible();
  await expect(page.getByTestId("add-collection")).toHaveCount(0);
  await page.getByTestId("add-mode-manual").click();
  await expect(page.getByTestId("project-title-input")).toBeVisible();
  await expect(page.getByTestId("add-collection")).toHaveCount(0);
});
