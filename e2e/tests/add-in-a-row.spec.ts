import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

const lampCover = "https://makerworld.com/en/models/1000020-ceiling-lamp-cable-cover";
const boardGameInsert = "https://makerworld.com/en/models/1000049-el-grande-board-game-insert";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

// Pastes into whichever field has the cursor, through the clipboard and the keyboard shortcut,
// without clicking anything first.
async function paste(page: Page, text: string) {
  await page.evaluate(`navigator.clipboard.writeText(${JSON.stringify(text)})`);
  await page.keyboard.press("ControlOrMeta+V");
}

function entry(page: Page, url: string) {
  return page.locator(`[data-testid="import-entry"][data-url="${url}"]`);
}

async function horizontalOverflow(page: Page) {
  return page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
}

test("on a phone, models added one after another keep the add page open with the cursor in the link field", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);

  await page.getByTestId("add-project-phone").click();
  await expect(page).toHaveURL(/\/add$/);
  await expect(page.getByTestId("import-url-input")).toBeFocused();
  await paste(page, lampCover);
  await expect(entry(page, lampCover)).toHaveAttribute("data-status", "loaded");
  expect(await horizontalOverflow(page)).toBe(0);
  await page.getByTestId("import-confirm-another").click();

  await expect(page.getByTestId("import-added")).toHaveAttribute("data-count", "1");
  await expect(page.getByTestId("import-entry")).toHaveCount(0);
  await expect(page).toHaveURL(/\/add$/);
  await expect(page.getByTestId("import-url-input")).toBeFocused();
  expect(await horizontalOverflow(page)).toBe(0);

  await paste(page, boardGameInsert);
  await expect(entry(page, boardGameInsert)).toHaveAttribute("data-status", "loaded");
  await page.getByTestId("import-confirm-another").click();
  await expect(page.getByTestId("import-added")).toHaveAttribute("data-count", "2");
  await expect(page.getByTestId("import-entry")).toHaveCount(0);

  await page.getByTestId("import-show-added").click();
  await expect(page).toHaveURL(/\/ideas$/);
  const cards = page.getByTestId("idea-card");
  await expect(cards).toHaveCount(2);
  expect((await cards.getByTestId("idea-title").allTextContents()).toSorted()).toEqual([
    "Ceiling lamp cable cover and screw",
    "El Grande Board Game Insert",
  ]);
  await expect(page.locator('[data-testid="idea-card"][data-highlighted="true"]')).toHaveCount(2);
});

test("with Queue as the import destination, models added one after another join the queue in that order", async ({
  page,
}) => {
  await signUp(page);
  await page.getByTestId("open-settings").click();
  await page.getByTestId("settings-importDestination-queue").click();
  await expect(
    page.getByTestId("settings-importDestination-queue").getByRole("radio"),
  ).toBeChecked();
  await page.goto("/add");

  await expect(page.getByTestId("import-url-input")).toBeFocused();
  await paste(page, boardGameInsert);
  await expect(entry(page, boardGameInsert)).toHaveAttribute("data-status", "loaded");
  await page.getByTestId("import-confirm-another").click();
  await expect(page.getByTestId("import-added")).toHaveAttribute("data-count", "1");
  await paste(page, lampCover);
  await expect(entry(page, lampCover)).toHaveAttribute("data-status", "loaded");
  await page.getByTestId("import-confirm-another").click();
  await expect(page.getByTestId("import-added")).toHaveAttribute("data-count", "2");

  await page.getByTestId("import-show-added").click();
  await expect(page).toHaveURL(/\/queue$/);
  await expect(page.getByTestId("queue-job-title")).toHaveText([
    "El Grande Board Game Insert",
    "Ceiling lamp cable cover and screw",
  ]);
});

test("on a phone, a project saved by hand to add another leaves an empty form with the cursor in the title", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);
  await page.goto("/add");
  await page.getByTestId("add-mode-manual").click();

  await page.getByTestId("project-save-another").click();
  await expect(page.getByTestId("project-title-error")).toBeVisible();
  await expect(page.getByTestId("add-saved-notice")).toHaveCount(0);

  await page.getByTestId("project-title-input").fill("Desk organiser");
  await page.getByTestId("add-plate").click();
  await page.getByTestId("plate-hours-input").fill("2");
  expect(await horizontalOverflow(page)).toBe(0);
  await page.getByTestId("project-save-another").click();

  await expect(page.getByTestId("add-saved-notice")).toBeVisible();
  await expect(page).toHaveURL(/\/add$/);
  await expect(page.getByTestId("project-title-input")).toBeFocused();
  await expect(page.getByTestId("project-title-input")).toHaveValue("");
  await expect(page.getByTestId("plate-row")).toHaveCount(0);
  expect(await horizontalOverflow(page)).toBe(0);

  await page.keyboard.type("Cable clip");
  await page.getByTestId("project-save").click();

  await expect(page).toHaveURL(/\/ideas$/);
  const cards = page.getByTestId("idea-card");
  await expect(cards).toHaveCount(2);
  expect((await cards.getByTestId("idea-title").allTextContents()).toSorted()).toEqual([
    "Cable clip",
    "Desk organiser",
  ]);
});
