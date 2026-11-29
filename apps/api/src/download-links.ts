import { createHmac, timingSafeEqual } from "node:crypto";
import { threemfLinkLifetimeMinutes } from "@print-planner/contracts";

// A link names one stored file and the second it stops working, signed so that neither can be
// changed. Its characters stay within what Bambu Studio passes through unaltered.
const tokenPattern =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([0-9]{1,15})\.([A-Za-z0-9_-]{43})$/;

export interface DownloadLinks {
  // The path at which the file can be fetched without a session until the link expires.
  create(fileId: string): string;
  // The file a link names, or undefined when it has expired or was altered.
  verify(token: string): string | undefined;
}

export function createDownloadLinks(secret: string, now: () => number): DownloadLinks {
  function sign(payload: string): string {
    return createHmac("sha256", secret).update(payload).digest("base64url");
  }

  return {
    create(fileId) {
      const expiresAt = Math.floor(now() / 1000) + threemfLinkLifetimeMinutes * 60;
      const payload = `${fileId}.${expiresAt}`;
      return `/api/downloads/${payload}.${sign(payload)}`;
    },
    verify(token) {
      const [, fileId, expiresAt, signature] = tokenPattern.exec(token) ?? [];
      if (fileId === undefined || expiresAt === undefined || signature === undefined) {
        return undefined;
      }
      const expected = sign(`${fileId}.${expiresAt}`);
      if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
        return undefined;
      }
      if (Number(expiresAt) * 1000 <= now()) {
        return undefined;
      }
      return fileId;
    },
  };
}
