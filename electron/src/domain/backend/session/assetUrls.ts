// The demo's Focus asset URL rewrite (demo_session.localize_asset_urls).

import { HOSTS } from "../catalog/focusParameters";

const HOST_TO_ASSET: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(HOSTS).map(([name, host]) => [host, name]),
);
const ASSET_URL = /https:\/\/([a-z]+\.focus\.example)\//;

/** Implements the `localizeAssetUrls` helper in the asset urls module. */
export function localizeAssetUrls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => localizeAssetUrls(item));
  if (typeof value === "string") {
    return value.replace(ASSET_URL, (match, host: string) => {
      const asset = HOST_TO_ASSET[host];
      return asset ? `/assets/${asset}/` : match;
    });
  }
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = localizeAssetUrls(item);
    return out;
  }
  return value;
}
