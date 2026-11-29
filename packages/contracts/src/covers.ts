export const coverMediaTypes = ["image/jpeg", "image/png", "image/webp"] as const;

export type CoverMediaType = (typeof coverMediaTypes)[number];

// The first bytes a cover type needs to be recognised.
export const coverSignatureLength = 12;

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

// A cover's type is read from the file itself, never from a name or a declared type, which can
// say anything. Anything that is not one of the cover types is undefined.
export function coverMediaType(bytes: Uint8Array): CoverMediaType | undefined {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return "image/jpeg";
  }
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return "image/webp";
  }
  return undefined;
}

export interface CoverError {
  error: "unsupported_type" | "too_large" | "imported_project";
}

export interface UploadLimit {
  maxBytes: number;
}
