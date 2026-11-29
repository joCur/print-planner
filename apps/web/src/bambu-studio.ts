// Bambu Studio registers a different link scheme per platform. On Windows and Linux it reads the
// download address from the file parameter; on macOS it reads everything after the scheme.
export type BambuStudioPlatform = "macos" | "windows-or-linux";

// Bambu Studio exists for Windows, macOS and Linux only. iPadOS reports itself as a Mac, so a Mac
// with a touch screen is taken for an iPad.
export function bambuStudioPlatform({
  userAgent,
  maxTouchPoints,
}: Pick<Navigator, "userAgent" | "maxTouchPoints">): BambuStudioPlatform | null {
  if (/Android|iPhone|iPad|iPod/.test(userAgent)) {
    return null;
  }
  if (/Macintosh/.test(userAgent)) {
    return maxTouchPoints > 1 ? null : "macos";
  }
  if (/Windows|Linux/.test(userAgent)) {
    return "windows-or-linux";
  }
  return null;
}

// Bambu Studio saves the download under the name given after the address and refuses a name
// whose extension is not .3mf or .3MF.
export function bambuStudioLink(
  platform: BambuStudioPlatform,
  downloadUrl: string,
  fileName: string,
): string {
  const name = /\.(?:3mf|3MF)$/.test(fileName) ? fileName : `${fileName}.3mf`;
  const target = encodeURIComponent(`${downloadUrl}&name=${name}`);
  return platform === "macos" ? `bambustudioopen://${target}` : `bambustudio://open?file=${target}`;
}

// MakerWorld opens a model's page on the profile its hash names, and its own button there opens
// that profile in Bambu Studio.
export function makerWorldProfileLink(link: string, profileId: string): string {
  const url = new URL(link);
  url.hash = `profileId-${profileId}`;
  return url.href;
}
