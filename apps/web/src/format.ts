import type { TFunction } from "i18next";

export function formatDuration(t: TFunction, totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours === 0
    ? t("units.durationMinutes", { minutes })
    : t("units.duration", { hours, minutes });
}

export function formatGrams(t: TFunction, language: string, grams: number): string {
  const formatted = new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(grams);
  return t("units.weight", { grams: formatted });
}

const megabyte = 1024 * 1024;

// Small files in whole kilobytes, at least one, so a file never reads as nothing.
export function formatFileSize(language: string, bytes: number): string {
  if (bytes >= megabyte) {
    return new Intl.NumberFormat(language, {
      style: "unit",
      unit: "megabyte",
      maximumFractionDigits: 1,
    }).format(bytes / megabyte);
  }
  return new Intl.NumberFormat(language, { style: "unit", unit: "kilobyte" }).format(
    Math.max(1, Math.round(bytes / 1024)),
  );
}
