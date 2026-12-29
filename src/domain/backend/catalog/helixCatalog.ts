// Read the msgpack files HX Edit 3.82 keeps in its res folder. The catalog files end every string with a NUL;
// callers that want plain values ask for cleaned strings, while patch tools keep the raw HX Edit keys.

import { decode } from "@msgpack/msgpack";

/** Strip the trailing NULs from every string in a decoded msgpack value, recursively. */
export function clean<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => clean(item)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[String(clean(key))] = clean(item);
    }
    return out as unknown as T;
  }
  return (typeof value === "string" ? value.replace(/\0+$/, "") : value) as T;
}

export interface CatalogLoadOptions {
  cleanStrings?: boolean;
}

/** Decode HX Edit's msgpack bytes; optionally strip the trailing NULs from every string. */
export function loadMessagePack<T = unknown>(bytes: Uint8Array, options: CatalogLoadOptions = {}): T {
  const value = decode(bytes) as T;
  return options.cleanStrings ? clean(value) : value;
}
