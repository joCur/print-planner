import { z } from "zod";

export const languages = ["en", "de"] as const;

export const importDestinations = ["ideas", "queue"] as const;

export const settingsSchema = z.object({
  // Empty until the user picks one; the app then follows the browser.
  language: z.enum(languages).nullable(),
  // Where a MakerWorld import lands: in Ideas, or queued once at the end of the queue.
  importDestination: z.enum(importDestinations),
});

export type Language = (typeof languages)[number];
export type ImportDestination = (typeof importDestinations)[number];
export type Settings = z.infer<typeof settingsSchema>;
