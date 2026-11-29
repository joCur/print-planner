import { account, type Database, session, user, verification } from "@print-planner/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

// Better Auth reads BETTER_AUTH_SECRET and BETTER_AUTH_URL from the environment itself;
// loadConfig requires both so the server refuses to start without them.
export function createAuth(db: Database) {
  return betterAuth({
    basePath: "/api/auth",
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification },
    }),
    emailAndPassword: { enabled: true },
  });
}
