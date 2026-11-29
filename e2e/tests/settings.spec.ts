import { randomUUID } from "node:crypto";
import { type Browser, expect, type Page, test } from "@playwright/test";

const password = "correct horse battery";

async function signUp(page: Page): Promise<string> {
  const email = `user-${randomUUID()}@example.com`;
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(email);
  await page.getByTestId("password-input").fill(password);
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
  return email;
}

async function pageWithLocale(browser: Browser, locale: string): Promise<Page> {
  const context = await browser.newContext({ locale });
  return context.newPage();
}

for (const [locale, language] of [
  ["de-DE", "de"],
  ["en-GB", "en"],
  ["fr-FR", "en"],
] as const) {
  test(`with no language chosen, a ${locale} browser gets the app in ${language}`, async ({
    browser,
  }) => {
    const page = await pageWithLocale(browser, locale);

    await signUp(page);

    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await page.context().close();
  });
}

test("a chosen language follows the account to the next sign-in on another device", async ({
  browser,
}) => {
  const page = await pageWithLocale(browser, "en-US");
  const email = await signUp(page);

  await page.getByTestId("open-settings").click();
  await page.getByTestId("settings-language-de").click();
  await expect(page.getByTestId("settings-language-de").getByRole("radio")).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await page.getByTestId("settings-sign-out").click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.context().close();

  const otherDevice = await pageWithLocale(browser, "en-US");
  await otherDevice.goto("/sign-in");
  await otherDevice.getByTestId("email-input").fill(email);
  await otherDevice.getByTestId("password-input").fill(password);
  await otherDevice.getByTestId("auth-submit").click();
  await expect(otherDevice.getByTestId("app-shell")).toBeVisible();

  await expect(otherDevice.locator("html")).toHaveAttribute("lang", "de");
  await otherDevice.context().close();
});

test("with Queue as the import destination, an imported model is queued instead of kept in Ideas", async ({
  page,
}) => {
  await signUp(page);
  await page.getByTestId("open-settings").click();
  await page.getByTestId("settings-importDestination-queue").click();
  await expect(
    page.getByTestId("settings-importDestination-queue").getByRole("radio"),
  ).toBeChecked();

  await page.getByTestId("add-project").click();
  await page.getByTestId("add-mode-link").click();
  await page
    .getByTestId("import-url-input")
    .fill("https://makerworld.com/en/models/1000016-stormlight-archive-bookmark#profileId-977265");
  await page.getByTestId("import-load").click();
  await page.getByTestId("import-confirm").click();

  await expect(page).toHaveURL(/\/queue$/);
  await expect(page.getByTestId("queue-job")).toHaveCount(1);
  await page.goto("/ideas");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("idea-card")).toHaveCount(0);
});
