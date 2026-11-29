import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

const password = "correct horse battery";
const url = "https://makerworld.com/en/models/1000016-stormlight-archive-bookmark#profileId-977265";

function importLink(text: string) {
  return `/import?url=${encodeURIComponent(text)}`;
}

async function signUp(page: Page, email: string) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(email);
  await page.getByTestId("password-input").fill(password);
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

async function expectImportStartedWith(page: Page, expectedUrl: string) {
  const entry = page.getByTestId("import-entry");
  await expect(entry).toHaveCount(1);
  await expect(entry).toHaveAttribute("data-url", expectedUrl);
  await expect(page.getByTestId("import-model")).toBeVisible();
  const fromLink = page
    .getByTestId("import-profile")
    .filter({ has: page.getByTestId("import-profile-from-link") });
  await expect(fromLink).toHaveAttribute("data-profile-id", "977265");
  await expect(fromLink.getByTestId("import-profile-checkbox")).toBeChecked();
}

test("opening the import link while signed in starts the import with that URL", async ({
  page,
}) => {
  await signUp(page, `user-${randomUUID()}@example.com`);

  await page.goto(importLink(url));
  await expectImportStartedWith(page, url);

  await page.getByTestId("import-confirm").click();
  await expect(page).toHaveURL(/\/ideas$/);
  await expect(page.getByTestId("idea-title")).toHaveText(
    "Stormlight archive - The Way of Kings Bookmark",
  );
});

test("opening the import link while signed out continues the import after signing in", async ({
  page,
}) => {
  const email = `user-${randomUUID()}@example.com`;
  await signUp(page, email);
  await page.getByTestId("sign-out").click();
  await expect(page).toHaveURL(/\/sign-in$/);

  await page.goto(importLink(url));
  await expect(page).toHaveURL(/\/sign-in\?/);
  await expect(page.getByTestId("app-shell")).toHaveCount(0);

  await page.getByTestId("email-input").fill(email);
  await page.getByTestId("password-input").fill(password);
  await page.getByTestId("auth-submit").click();

  await expect(page).toHaveURL(/\/import\?/);
  await expectImportStartedWith(page, url);
});

test("the import link uses the first URL in shared text", async ({ page }) => {
  await signUp(page, `user-${randomUUID()}@example.com`);

  await page.goto(
    importLink(`Look at this bookmark: ${url}. Also nice: https://makerworld.com/en/models/1`),
  );
  await expectImportStartedWith(page, url);
});
