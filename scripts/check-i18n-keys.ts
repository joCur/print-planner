import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

// The web app's strings, and the API's for the emails it sends.
const localeDirs = ["../apps/web/src/locales", "../apps/api/src/locales"].map((dir) =>
  join(import.meta.dirname, dir),
);

function flattenKeys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, child]) =>
    flattenKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

let missingCount = 0;
for (const localesDir of localeDirs) {
  const files = (await readdir(localesDir)).filter((file) => file.endsWith(".json"));
  const keysByLocale = new Map<string, Set<string>>();
  for (const file of files) {
    const content: unknown = JSON.parse(await readFile(join(localesDir, file), "utf8"));
    keysByLocale.set(join(localesDir, file), new Set(flattenKeys(content)));
  }

  const allKeys = new Set([...keysByLocale.values()].flatMap((keys) => [...keys]));
  for (const [file, keys] of keysByLocale) {
    for (const key of allKeys) {
      if (!keys.has(key)) {
        console.error(`${file} is missing key "${key}"`);
        missingCount++;
      }
    }
  }
  if (missingCount === 0) {
    console.log(`${allKeys.size} keys present in all ${files.length} locales of ${localesDir}.`);
  }
}

if (missingCount > 0) {
  process.exitCode = 1;
}
