import { resetLinkLifetimeMinutes } from "@print-planner/contracts";
import { account, type Database, session, user, verification } from "@print-planner/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { Mailer } from "./mail.ts";
import { mailLanguage, passwordResetMail } from "./password-reset-mail.ts";
import { findSettings } from "./settings.ts";

// Better Auth reads BETTER_AUTH_SECRET and BETTER_AUTH_URL from the environment itself;
// loadConfig requires both so the server refuses to start without them.
export function createAuth(
  db: Database,
  { registrationEnabled, mailer }: { registrationEnabled: boolean; mailer: Mailer | null },
) {
  return betterAuth({
    basePath: "/api/auth",
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification },
    }),
    emailAndPassword: {
      enabled: true,
      resetPasswordTokenExpiresIn: resetLinkLifetimeMinutes * 60,
      revokeSessionsOnPasswordReset: true,
      // Without a mailer Better Auth refuses reset requests, and the sign-in page offers none.
      ...(mailer && {
        sendResetPassword: async ({ user: account, url, token }, request) => {
          // Better Auth's own link goes through its redirect endpoint; the app's page takes the
          // token directly and reports an invalid one when the new password is submitted.
          const link = new URL("/reset-password", url);
          link.searchParams.set("token", token);
          const { language } = await findSettings(db, account.id);
          const acceptLanguage = request?.headers.get("accept-language") ?? null;
          await mailer.send(
            passwordResetMail(account.email, link, mailLanguage(language, acceptLanguage)),
          );
        },
      }),
    },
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
