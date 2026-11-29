import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL must point to a PostgreSQL database for end-to-end tests");
}

const port = 3100;
const closedPort = 3101;
const makerWorldPort = 3102;
const smtpPort = 3103;
export const mailStandInPort = 3104;
const plainHttpPort = 3105;
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

// A second server with sign-up switched off and no mail server, because both are read once at
// start.
const closedServerSpecs = ["registration-disabled.spec.ts", "password-reset-unavailable.spec.ts"];

// Browsers count localhost as a secure context, a home server reached over plain HTTP by its
// address or host name not. The browser maps this host name to the loopback address so that a
// third server is reached the way a home server is.
const plainHttpHost = "print-planner.test";
const plainHttpSpecs = ["plain-http.spec.ts"];

const sharedEnv = {
  DATABASE_URL: databaseUrl,
  WEB_DIST_DIR: `${repoRoot}apps/web/dist`,
  BETTER_AUTH_SECRET: "end-to-end-tests-secret-at-least-32-characters",
  DOWNLOAD_LINK_SECRET: "end-to-end-tests-download-link-secret-of-32-chars",
  UPLOAD_DIR: mkdtempSync(join(tmpdir(), "print-planner-e2e-")),
  // Low enough that a file just over it still fits what Playwright hands to a file input (50 MB).
  UPLOAD_MAX_MB: "20",
  MAKERWORLD_API_URL: `http://localhost:${makerWorldPort}`,
  MAKERWORLD_IMAGE_URL: `http://localhost:${makerWorldPort}`,
};

// Plays MakerWorld for the app servers, from the recorded fixtures.
const makerWorldStandIn = {
  command: `node e2e/makerworld-stand-in.ts ${makerWorldPort}`,
  cwd: repoRoot,
  url: `http://localhost:${makerWorldPort}/health`,
  reuseExistingServer: false,
};

// Plays the SMTP server for the first app server and lists the emails it received.
const mailStandIn = {
  command: `node e2e/mail-stand-in.ts ${smtpPort} ${mailStandInPort}`,
  cwd: repoRoot,
  url: `http://localhost:${mailStandInPort}/health`,
  reuseExistingServer: false,
};

const mailEnv = {
  SMTP_URL: `smtp://localhost:${smtpPort}`,
  MAIL_FROM: "Print Planner <planner@example.com>",
};

function server(serverPort: number, registrationEnabled: boolean, env: Record<string, string>) {
  return {
    command: "node apps/api/src/main.ts",
    cwd: repoRoot,
    url: `http://localhost:${serverPort}/api/health`,
    reuseExistingServer: false,
    env: {
      ...sharedEnv,
      PORT: String(serverPort),
      BETTER_AUTH_URL: `http://localhost:${serverPort}`,
      REGISTRATION_ENABLED: String(registrationEnabled),
      ...env,
    },
  };
}

export default defineConfig({
  testDir: "./tests",
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    locale: "en-US",
    trace: "off",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: [...closedServerSpecs, ...plainHttpSpecs],
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${port}` },
    },
    {
      name: "chromium, registration and mail disabled",
      testMatch: closedServerSpecs,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${closedPort}` },
    },
    {
      name: "chromium, plain HTTP on a host name other than localhost",
      testMatch: plainHttpSpecs,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: `http://${plainHttpHost}:${plainHttpPort}`,
        launchOptions: { args: [`--host-resolver-rules=MAP ${plainHttpHost} 127.0.0.1`] },
      },
    },
  ],
  webServer: [
    makerWorldStandIn,
    mailStandIn,
    server(port, true, mailEnv),
    server(closedPort, false, {}),
    server(plainHttpPort, true, { BETTER_AUTH_URL: `http://${plainHttpHost}:${plainHttpPort}` }),
  ],
});
