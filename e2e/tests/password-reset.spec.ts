import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { mailStandInPort } from "../playwright.config.ts";

const oldPassword = "correct horse battery";
const newPassword = "a brand new passphrase";

interface ReceivedMail {
  text: string;
}

async function resetLinkSentTo(email: string): Promise<string> {
  let link: string | undefined;
  await expect(async () => {
    const response = await fetch(
      `http://localhost:${mailStandInPort}/messages?to=${encodeURIComponent(email)}`,
    );
    const mails = (await response.json()) as ReceivedMail[];
    expect(mails).toHaveLength(1);
    link = /https?:\/\/\S+/.exec(mails[0]?.text ?? "")?.[0];
    expect(link).toBeDefined();
  }).toPass();
  if (link === undefined) {
    throw new Error(`No reset link was sent to ${email}`);
  }
  return link;
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByTestId("email-input").fill(email);
  await page.getByTestId("password-input").fill(password);
  await page.getByTestId("auth-submit").click();
}

test("a forgotten password is reset through the emailed link", async ({ page }) => {
  const email = `user-${randomUUID()}@example.com`;
  await page.goto("/sign-up");
  await signIn(page, email, oldPassword);
  await expect(page.getByTestId("app-shell")).toBeVisible();
  await page.getByTestId("sign-out").click();

  await page.getByTestId("forgot-password").click();
  await page.getByTestId("email-input").fill(email);
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("reset-link-sent")).toBeVisible();

  await page.goto(await resetLinkSentTo(email));
  await page.getByTestId("password-input").fill(newPassword);
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("password-changed")).toBeVisible();

  await page.getByTestId("continue-to-sign-in").click();
  await signIn(page, email, oldPassword);
  await expect(page.getByTestId("auth-error")).toBeVisible();
  await signIn(page, email, newPassword);
  await expect(page.getByTestId("app-shell")).toBeVisible();
});
