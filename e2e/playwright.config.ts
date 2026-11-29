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
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

// A second server with sign-up switched off, because the switch is read once at start.
const closedRegistrationSpec = "registration-disabled.spec.ts";

const sharedEnv = {
  DATABASE_URL: databaseUrl,
  WEB_DIST_DIR: `${repoRoot}apps/web/dist`,
  BETTER_AUTH_SECRET: "end-to-end-tests-secret-at-least-32-characters",
  UPLOAD_DIR: mkdtempSync(join(tmpdir(), "print-planner-e2e-")),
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

function server(serverPort: number, registrationEnabled: boolean) {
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
      testIgnore: closedRegistrationSpec,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${port}` },
    },
    {
      name: "chromium, registration disabled",
      testMatch: closedRegistrationSpec,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${closedPort}` },
    },
  ],
  webServer: [makerWorldStandIn, server(port, true), server(closedPort, false)],
});
