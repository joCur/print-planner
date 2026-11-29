import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "api",
    include: ["test/**/*.test.ts"],
    // Every test file migrates the one shared database on start; concurrent migrations on a
    // fresh database race on creating Drizzle's migrations table.
    fileParallelism: false,
    env: {
      BETTER_AUTH_SECRET: "api-tests-secret-that-is-at-least-32-characters",
      BETTER_AUTH_URL: "http://localhost:3000",
      DOWNLOAD_LINK_SECRET: "api-tests-download-link-secret-of-32-characters",
      UPLOAD_DIR: mkdtempSync(join(tmpdir(), "print-planner-api-tests-")),
    },
  },
});
