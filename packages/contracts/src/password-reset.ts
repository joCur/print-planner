import { z } from "zod";

export const passwordResetResponseSchema = z.object({
  enabled: z.boolean(),
});

export type PasswordResetResponse = z.infer<typeof passwordResetResponseSchema>;

// How long an emailed reset link works; the server enforces it, the pages and the email name it.
export const resetLinkLifetimeMinutes = 60;
