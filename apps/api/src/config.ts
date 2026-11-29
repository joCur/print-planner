import { z } from "zod";

const configSchema = z.object({
  DATABASE_URL: z.url(),
  PORT: z.coerce.number().int().positive().default(3000),
  WEB_DIST_DIR: z.string().min(1).optional(),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url(),
  REGISTRATION_ENABLED: z.stringbool().default(true),
  UPLOAD_DIR: z.string().min(1),
  // MakerWorld's design API and image host. Only tests point them at a local stand-in.
  MAKERWORLD_API_URL: z.url().default("https://api.bambulab.com"),
  MAKERWORLD_IMAGE_URL: z.url().default("https://makerworld.bblmw.com"),
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  return configSchema.parse(env);
}
