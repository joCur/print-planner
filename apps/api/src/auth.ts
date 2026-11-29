import { account, type Database, session, user, verification } from "@print-planner/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";

// Better Auth reads BETTER_AUTH_SECRET and BETTER_AUTH_URL from the environment itself;
// loadConfig requires both so the server refuses to start without them.
export function createAuth(
  db: Database,
  { registrationEnabled }: { registrationEnabled: boolean },
) {
  return betterAuth({
    basePath: "/api/auth",
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification },
    }),
    emailAndPassword: { enabled: true },
    hooks: {
      // Better Auth's own disableSignUp answers 400; a closed instance is a refusal, not a bad request.
      before: createAuthMiddleware(async (ctx) => {
        if (!registrationEnabled && ctx.path === "/sign-up/email") {
          throw new APIError("FORBIDDEN", {
            code: "REGISTRATION_DISABLED",
            message: "Registration is disabled on this instance",
          });
        }
      }),
    },
  });
}
