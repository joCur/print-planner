import { z } from "zod";

const configSchema = z
  .object({
    DATABASE_URL: z.url(),
    PORT: z.coerce.number().int().positive().default(3000),
    WEB_DIST_DIR: z.string().min(1).optional(),
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.url(),
    // Signs the short-lived links that hand a 3MF to Bambu Studio without a session.
    DOWNLOAD_LINK_SECRET: z.string().min(32),
    REGISTRATION_ENABLED: z.stringbool().default(true),
    UPLOAD_DIR: z.string().min(1),
    // The largest file a user may upload, in megabytes.
    UPLOAD_MAX_MB: z.coerce.number().positive().default(100),
    // MakerWorld's design API and image host. Only tests point them at a local stand-in.
    MAKERWORLD_API_URL: z.url().default("https://api.bambulab.com"),
    MAKERWORLD_IMAGE_URL: z.url().default("https://makerworld.bblmw.com"),
    // Optional mail delivery for password reset; both or neither.
    SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
    MAIL_FROM: z.string().min(1).optional(),
  })
  .refine((config) => (config.SMTP_URL === undefined) === (config.MAIL_FROM === undefined), {
    message: "SMTP_URL and MAIL_FROM must be set together",
    path: ["MAIL_FROM"],
  });

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  return configSchema.parse(env);
}
