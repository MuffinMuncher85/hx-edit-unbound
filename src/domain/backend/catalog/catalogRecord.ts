// Helpers for HX Edit's msgpack records: catalog files may be decoded raw (NUL-terminated keys and
// strings) or cleaned, so field access accepts either shape without importing the filesystem.

export type UnknownRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is UnknownRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function recordValue(record: UnknownRecord, name: string): unknown {
  if (Object.prototype.hasOwnProperty.call(record, name)) return record[name];
  return record[`${name}\0`];
}

export function recordText(record: UnknownRecord, name: string): string | undefined {
  const value = recordValue(record, name);
  return typeof value === "string" ? value.replace(/\0+$/, "") : undefined;
}

export function recordNumber(record: UnknownRecord, name: string): number | undefined {
  const value = recordValue(record, name);
  return typeof value === "number" ? value : undefined;
}

export function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneValue(item)) as unknown as T;
  if (isRecord(value)) {
    const out: UnknownRecord = {};
    for (const [key, item] of Object.entries(value)) out[key] = cloneValue(item);
    return out as T;
  }
  return value;
}
