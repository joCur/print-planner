import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

test("a MakerWorld link becomes a project in Ideas with the chosen profile and its cover", async ({
  page,
}) => {
  await signUp(page);

  await page.getByTestId("add-project").click();
  await expect(page.getByTestId("add-mode-link")).toHaveAttribute("aria-selected", "true");
  await page
    .getByTestId("import-url-input")
    .fill("https://makerworld.com/en/models/1000016-stormlight-archive-bookmark#profileId-977265");
  await page.getByTestId("import-load").click();

  const profiles = page.getByTestId("import-profile");
  await expect(profiles).toHaveCount(2);
  const fromLink = profiles.filter({ has: page.getByTestId("import-profile-from-link") });
  await expect(fromLink).toHaveAttribute("data-profile-id", "977265");
  await expect(fromLink.getByTestId("import-profile-checkbox")).toBeChecked();

  await fromLink.click();
  await expect(fromLink.getByTestId("import-profile-checkbox")).not.toBeChecked();
  await expect(page.getByTestId("import-confirm")).toBeDisabled();
  const other = page.locator('[data-testid="import-profile"][data-profile-id="2979908"]');
  await other.click();
  await expect(other.getByTestId("import-profile-checkbox")).toBeChecked();
  await page.getByTestId("import-confirm").click();

  await expect(page).toHaveURL(/\/ideas$/);
  const card = page.getByTestId("idea-card");
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId("idea-title")).toHaveText(
    "Stormlight archive - The Way of Kings Bookmark",
  );
  await expect(card.getByTestId("idea-total-time")).toHaveAttribute("data-total-minutes", "370");
  const cover = card.getByTestId("project-cover-image");
  await expect(cover).toHaveAttribute("src", /^\/api\/projects\/[^/]+\/cover\?v=[^&]+$/);
  // The stand-in's cover is a 2 by 2 pixel image; a broken image would have no width.
  await expect(cover).toHaveJSProperty("naturalWidth", 2);
});

test("on a phone, each profile shows every printer it fits, and two chosen profiles become two projects", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);
  await page.goto("/add");
  await page
    .getByTestId("import-url-input")
    .fill("https://makerworld.com/en/models/1000010-i-love-malta-keychain");
  await page.getByTestId("import-load").click();

  const profiles = page.getByTestId("import-profile");
  await expect(profiles).toHaveCount(3);
  await expect(profiles.first().getByTestId("import-profile-printer")).toHaveText([
    "A1",
    "A1 mini",
    "A2L",
    "H2C",
    "H2D",
    "H2D Pro",
    "H2S",
    "H3C",
    "P1P",
    "P1S",
    "P2S",
    "P3C",
    "X1",
    "X1 Carbon",
    "X1E",
    "X2D",
  ]);
  // The link names no profile, so nothing is chosen yet.
  await expect(page.getByTestId("import-confirm")).toBeDisabled();
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);

  await profiles.nth(0).click();
  await profiles.nth(1).click();
  await page.getByTestId("import-confirm").click();

  await expect(page).toHaveURL(/\/ideas$/);
  const cards = page.getByTestId("idea-card");
  await expect(cards).toHaveCount(2);
  // Both are created at the same moment, so their order in Ideas is not fixed.
  expect((await cards.getByTestId("idea-title").allTextContents()).toSorted()).toEqual([
    "I Love Malta Keychain – AMS Version (Multicolor)",
    "I Love Malta Keychain – Pause Version",
  ]);
  await expect(page.locator('[data-testid="idea-card"][data-highlighted="true"]')).toHaveCount(2);
});

test("when MakerWorld fails, the link lands in the manual form and the project is still added", async ({
  page,
}) => {
  const url = "https://makerworld.com/en/models/1000500-desk-organizer";
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();

  await page.getByTestId("add-project").click();
  await page.getByTestId("add-mode-link").click();
  await page.getByTestId("import-url-input").fill(url);
  await page.getByTestId("import-load").click();

  await expect(page.getByTestId("add-mode-manual")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("import-fallback-notice")).toHaveAttribute(
    "data-reason",
    "import_failed",
  );
  await expect(page.getByTestId("project-link-input")).toHaveValue(url);
  await expect(page.getByTestId("project-notes-input")).toHaveValue("");

  await page.getByTestId("project-title-input").fill("Desk organizer");
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.getByTestId("idea-title")).toHaveText("Desk organizer");
});
