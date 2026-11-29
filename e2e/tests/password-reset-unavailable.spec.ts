import { expect, test } from "@playwright/test";

test("the sign-in page offers no password reset without a mail server", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByTestId("auth-form")).toBeVisible();
  await expect(page.getByTestId("forgot-password")).toHaveCount(0);

  await page.goto("/forgot-password");
  await expect(page).toHaveURL(/\/sign-in$/);
});
