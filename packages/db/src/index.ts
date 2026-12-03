import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.ts";

// The API builds its own filters for updates and deletes without depending on Drizzle itself.
export { and, eq, inArray, max, ne, notExists, sql } from "drizzle-orm";

export {
  account,
  collection,
  collectionProject,
  filament,
  file,
  plate,
  printJob,
  project,
  session,
  user,
  userSettings,
  verification,
} from "./schema.ts";

export function createDatabase(databaseUrl: string) {
  // Drizzle's migrator issues CREATE ... IF NOT EXISTS on every start; the resulting
  // notices are expected and would otherwise be printed as noise on each boot.
  const client = postgres(databaseUrl, { onnotice: () => {} });
  const db = drizzle(client, { schema });
  return {
    db,
    close: () => client.end(),
  };
}

export type Database = ReturnType<typeof createDatabase>["db"];

export async function pingDatabase(db: Database): Promise<void> {
  await db.execute(sql`select 1`);
}
