import { threemfMediaType } from "@print-planner/contracts";
import { type Database, eq, file } from "@print-planner/db";
import type { Storage } from "@print-planner/storage";
import { Hono } from "hono";
import type { DownloadLinks } from "./download-links.ts";
import { attachmentDisposition, fileKey } from "./project-rows.ts";

// Bambu Studio fetches the file itself, without the user's session, so the signed link is the
// only access check here.
export function createDownloadRoutes(db: Database, storage: Storage, links: DownloadLinks) {
  return new Hono().get("/:token", async (c) => {
    const fileId = links.verify(c.req.param("token"));
    if (fileId === undefined) {
      return c.body(null, 403);
    }
    // A replaced 3MF or a deleted project takes its file along, and the link with it.
    const [stored] = await db
      .select({ userId: file.userId, name: file.name })
      .from(file)
      .where(eq(file.id, fileId));
    if (!stored) {
      return c.body(null, 404);
    }
    const bytes = await storage.read(fileKey(stored.userId, fileId));
    return c.body(bytes, 200, {
      "content-type": threemfMediaType,
      "content-disposition": attachmentDisposition(stored.name),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
  });
}
