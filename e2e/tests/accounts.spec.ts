import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

const password = "correct horse battery";

async function submitCredentials(page: Page, email: string, attempt: string) {
  await page.getByTestId("email-input").fill(email);
  await page.getByTestId("password-input").fill(attempt);
  await page.getByTestId("auth-submit").click();
}

test("an account can sign up, sign out and sign in again", async ({ page }) => {
  const email = `user-${randomUUID()}@example.com`;

  await page.goto("/sign-up");
  await submitCredentials(page, email, password);

  await expect(page.getByTestId("app-shell")).toBeVisible();
  await expect(page).toHaveURL(/\/queue$/);

  await page.getByTestId("sign-out").click();
  await expect(page).toHaveURL(/\/sign-in$/);

  for (const path of ["/", "/ideas", "/queue", "/printed"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByTestId("app-shell")).toHaveCount(0);
  }

  await submitCredentials(page, email, "wrong password entirely");
  await expect(page.getByTestId("auth-error")).toBeVisible();
  await expect(page.getByTestId("app-shell")).toHaveCount(0);

  await submitCredentials(page, email, password);
  await expect(page.getByTestId("app-shell")).toBeVisible();
});
