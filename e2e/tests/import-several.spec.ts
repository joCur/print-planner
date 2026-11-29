import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

const bookmark =
  "https://makerworld.com/en/models/1000016-stormlight-archive-bookmark#profileId-977265";
const lampCover = "https://makerworld.com/en/models/1000020-ceiling-lamp-cable-cover";
const boardGameInsert = "https://makerworld.com/en/models/1000049-el-grande-board-game-insert";
const keychain = "https://makerworld.com/en/models/1000010-i-love-malta-keychain";
// The MakerWorld stand-in answers this model with a server error.
const failingModel = "https://makerworld.com/en/models/1000500-desk-organizer";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

// Pastes the way a user does: through the clipboard and the keyboard shortcut.
async function paste(page: Page, text: string) {
  await page.evaluate(`navigator.clipboard.writeText(${JSON.stringify(text)})`);
  await page.getByTestId("import-url-input").focus();
  await page.keyboard.press("ControlOrMeta+V");
}

function entry(page: Page, url: string) {
  return page.locator(`[data-testid="import-entry"][data-url="${url}"]`);
}

test("pasted links load right away, and one click adds every chosen profile of every model", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/add");

  await paste(page, bookmark);
  await expect(page.getByTestId("import-url-input")).toHaveValue("");
  await expect(entry(page, bookmark)).toHaveAttribute("data-status", "loaded");

  await paste(page, `${lampCover}\n${boardGameInsert}\n`);
  await expect(page.getByTestId("import-url-input")).toHaveValue("");
  await paste(page, bookmark);
  await expect(page.getByTestId("import-entry")).toHaveCount(3);
  await expect(page.locator('[data-testid="import-entry"][data-status="loaded"]')).toHaveCount(3);

  // Each model's profile is chosen: the bookmark's by its link, the others as their only one.
  await expect(page.getByTestId("import-confirm")).toHaveAttribute("data-count", "3");
  await page.getByTestId("import-confirm").click();

  await expect(page).toHaveURL(/\/ideas$/);
  const cards = page.getByTestId("idea-card");
  await expect(cards).toHaveCount(3);
  expect((await cards.getByTestId("idea-title").allTextContents()).toSorted()).toEqual([
    "Ceiling lamp cable cover and screw",
    "El Grande Board Game Insert",
    "Stormlight archive - The Way of Kings Bookmark",
  ]);
  await expect(page.locator('[data-testid="idea-card"][data-highlighted="true"]')).toHaveCount(3);
});

test("with Queue as the import destination, models added together join the queue in list order", async ({
  page,
}) => {
  await signUp(page);
  await page.getByTestId("open-settings").click();
  await page.getByTestId("settings-importDestination-queue").click();
  await expect(
    page.getByTestId("settings-importDestination-queue").getByRole("radio"),
  ).toBeChecked();
  await page.goto("/add");

  await paste(page, `${lampCover}\n${boardGameInsert}`);
  await expect(page.locator('[data-testid="import-entry"][data-status="loaded"]')).toHaveCount(2);
  await expect(page.getByTestId("import-entry").first()).toHaveAttribute("data-url", lampCover);
  await page.getByTestId("import-confirm").click();

  await expect(page).toHaveURL(/\/queue$/);
  await expect(page.getByTestId("queue-job-title")).toHaveText([
    "Ceiling lamp cable cover and screw",
    "El Grande Board Game Insert",
  ]);
});

test("on a phone, models that are not ready stay while the others are added, and a removed one is not imported", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);
  await page.goto("/add");

  await paste(
    page,
    `${keychain}\nhttps://example.com/models/12345-not-makerworld\n${lampCover}\n${boardGameInsert}`,
  );
  await expect(entry(page, "https://example.com/models/12345-not-makerworld")).toHaveAttribute(
    "data-status",
    "refused",
  );
  await expect(page.getByTestId("import-entry-error")).toHaveAttribute(
    "data-failure",
    "invalid_url",
  );
  await expect(page.locator('[data-testid="import-entry"][data-status="loaded"]')).toHaveCount(3);
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);

  await entry(page, boardGameInsert).getByTestId("import-entry-remove").click();
  await expect(entry(page, boardGameInsert)).toHaveCount(0);
  // The keychain has several profiles and its link names none, so it waits for a choice.
  await page.getByTestId("import-confirm").click();

  await expect(page.getByTestId("import-added")).toHaveAttribute("data-count", "1");
  await expect(page).toHaveURL(/\/add$/);
  await expect(page.getByTestId("import-entry")).toHaveCount(2);
  await expect(entry(page, lampCover)).toHaveCount(0);

  await entry(page, keychain).getByTestId("import-profile").first().click();
  await page.getByTestId("import-confirm").click();
  await expect(page.getByTestId("import-entry")).toHaveCount(1);
  await expect(page).toHaveURL(/\/add$/);

  await page.getByTestId("import-entry-remove").click();
  await page.goto("/ideas");
  const cards = page.getByTestId("idea-card");
  await expect(cards).toHaveCount(2);
  expect((await cards.getByTestId("idea-title").allTextContents()).toSorted()).toEqual([
    "Ceiling lamp cable cover and screw",
    "I Love Malta Keychain",
  ]);
});

test("when MakerWorld fails for one of two models, it is added by hand and the page returns to the other", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/add");

  await paste(page, `${failingModel}\n${lampCover}`);
  await expect(entry(page, failingModel).getByTestId("import-entry-unavailable")).toHaveAttribute(
    "data-reason",
    "import_failed",
  );
  await expect(entry(page, lampCover)).toHaveAttribute("data-status", "loaded");
  await expect(page.getByTestId("add-mode-link")).toHaveAttribute("aria-selected", "true");

  await entry(page, failingModel).getByTestId("import-entry-manual").click();
  await expect(page.getByTestId("add-mode-manual")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("project-link-input")).toHaveValue(failingModel);
  await page.getByTestId("project-title-input").fill("Desk organizer");
  await page.getByTestId("project-save").click();

  await expect(page.getByTestId("add-mode-link")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("import-entry")).toHaveCount(1);
  await expect(entry(page, lampCover)).toHaveAttribute("data-status", "loaded");
  await expect(page.getByTestId("import-added")).toHaveAttribute("data-count", "1");

  await page.getByTestId("import-confirm").click();
  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.locator('[data-testid="idea-card"][data-highlighted="true"]')).toHaveCount(2);
});
