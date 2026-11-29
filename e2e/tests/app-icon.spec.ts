import { expect, type Page, test } from "@playwright/test";

const tabIcon = 'link[rel="icon"][type="image/svg+xml"]';

const declaredIcons = [
  { name: "SVG favicon", selector: tabIcon },
  { name: "ICO favicon", selector: 'link[rel="icon"][href$=".ico"]' },
  { name: "Apple touch icon", selector: 'link[rel="apple-touch-icon"]' },
];

async function iconHref(page: Page, selector: string) {
  const href = await page.locator(selector).getAttribute("href");
  if (href === null) {
    throw new Error(`The page declares no ${selector}`);
  }
  return href;
}

test("every declared icon is served as an image", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByTestId("auth-form")).toBeVisible();

  for (const icon of declaredIcons) {
    const response = await page.request.get(await iconHref(page, icon.selector));
    expect(response.status(), icon.name).toBe(200);
    // An unknown path falls back to the app's HTML with status 200, so the media type tells
    // whether the file itself was served.
    expect(response.headers()["content-type"], icon.name).toMatch(/^image\//);
  }
});

test("the logo next to the app name shows the tab icon", async ({ page }) => {
  await page.goto("/sign-in");
  const href = await iconHref(page, tabIcon);

  const logo = page.getByTestId("app-logo");
  await expect(logo).toHaveJSProperty("currentSrc", new URL(href, page.url()).href);
  await expect(logo).not.toHaveJSProperty("naturalWidth", 0);
});
