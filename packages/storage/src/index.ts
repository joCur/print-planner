import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

// Keys are built by the API from ids, never from user input; the pattern still keeps every key
// inside the storage root.
const keyPattern = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;

export interface Storage {
  put(key: string, bytes: Uint8Array): Promise<void>;
  read(key: string): Promise<Uint8Array<ArrayBuffer>>;
  delete(key: string): Promise<void>;
}

export function createFileSystemStorage(root: string): Storage {
  const base = resolve(root);

  function pathOf(key: string): string {
    if (!keyPattern.test(key)) {
      throw new Error(`Storage key ${JSON.stringify(key)} is not a valid key`);
    }
    const path = join(base, key);
    if (!path.startsWith(base + sep)) {
      throw new Error(`Storage key ${JSON.stringify(key)} leaves the storage root`);
    }
    return path;
  }

  return {
    async put(key, bytes) {
      const path = pathOf(key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, { flag: "wx" });
    },
    async read(key) {
      return new Uint8Array(await readFile(pathOf(key)));
    },
    async delete(key) {
      await rm(pathOf(key));
    },
  };
}
