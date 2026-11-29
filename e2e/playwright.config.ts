import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL must point to a PostgreSQL database for end-to-end tests");
}

const port = 3100;
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig({
  testDir: "./tests",
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    locale: "en-US",
    trace: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node apps/api/src/main.ts",
    cwd: repoRoot,
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: databaseUrl,
      PORT: String(port),
      WEB_DIST_DIR: `${repoRoot}apps/web/dist`,
      BETTER_AUTH_SECRET: "end-to-end-tests-secret-at-least-32-characters",
      BETTER_AUTH_URL: `http://localhost:${port}`,
    },
  },
});
