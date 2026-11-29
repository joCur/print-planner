import { expect, test } from "@playwright/test";

test("the sign-in page offers no sign-up when registration is disabled", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByTestId("auth-form")).toBeVisible();
  await expect(page.getByTestId("auth-switch")).toHaveCount(0);

  await page.goto("/sign-up");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByTestId("auth-switch")).toHaveCount(0);
});
