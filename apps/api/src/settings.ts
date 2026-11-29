import { type Settings, settingsSchema, type ValidationError } from "@print-planner/contracts";
import { type Database, eq, userSettings } from "@print-planner/db";
import { Hono } from "hono";
import { validator } from "hono/validator";
import type { Transaction } from "./project-rows.ts";
import type { SessionVariables } from "./session.ts";

const defaults: Settings = { language: null, importDestination: "ideas" };

const settingsRequest = validator("json", (value, c) => {
  const parsed = settingsSchema.safeParse(value);
  if (!parsed.success) {
    return c.json({ error: "validation_failed" } satisfies ValidationError, 400);
  }
  return parsed.data;
});

export async function findSettings(db: Database | Transaction, userId: string): Promise<Settings> {
  const [row] = await db
    .select({ language: userSettings.language, importDestination: userSettings.importDestination })
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  return row ?? defaults;
}

export function createSettingsRoutes(db: Database) {
  return new Hono<{ Variables: SessionVariables }>()
    .get("/", async (c) => c.json<Settings>(await findSettings(db, c.get("userId")), 200))
    .put("/", settingsRequest, async (c) => {
      const settings = c.req.valid("json");
      await db
        .insert(userSettings)
        .values({ userId: c.get("userId"), ...settings })
        .onConflictDoUpdate({
          target: userSettings.userId,
          set: { ...settings, updatedAt: new Date() },
        });
      return c.json<Settings>(settings, 200);
    });
}
