import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "api",
    include: ["test/**/*.test.ts"],
    env: {
      BETTER_AUTH_SECRET: "api-tests-secret-that-is-at-least-32-characters",
      BETTER_AUTH_URL: "http://localhost:3000",
    },
  },
});
