// The Focus view's capture picture URLs and capture gallery entries.

import { pictureUrl, quoteComponent, type FocusHost } from "./focusParameters";

export interface FocusPicture {
  name: string;
  group: string;
  urls: string[];
}

/** Implements the `capturePicturesOf` helper in the focus pictures module. */
export function capturePicturesOf(folders: Partial<Record<FocusHost, string>>): string[] {
  const pictures: string[] = [];
  for (const host of ["capturesfull", "captures"] as const) {
    if (!folders[host]) continue;
    pictures.push(pictureUrl(host, "{icon}.png").replace("%7Bicon%7D", "{icon}"));
  }
  return pictures;
}

/** Adds the capture gallery. */
export function addCaptureGallery(
  gallery: Record<string, FocusPicture>,
  pictures: string[],
  icons: readonly string[],
): void {
  if (pictures.length === 0) return;
  for (const icon of icons) {
    const words = icon.replaceAll("_", " ");
    const name = `${words.charAt(0).toUpperCase()}${words.slice(1).toLowerCase()}`;
    gallery[`capture:${icon}`] = {
      name,
      group: "NAM",
      urls: pictures.map((url) => url.replace("{icon}", quoteComponent(icon))),
    };
  }
}
