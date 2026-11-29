import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("a MakerWorld link becomes a project in Ideas with the chosen profile and its cover", async ({
  page,
}) => {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();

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
  await expect(fromLink.getByTestId("import-profile-radio")).toBeChecked();

  const other = page.locator('[data-testid="import-profile"][data-profile-id="2979908"]');
  await other.click();
  await expect(other.getByTestId("import-profile-radio")).toBeChecked();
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
