// Shared MessagePack wire shapes and the hidden float markers that keep float32 values
// distinguishable from integers after decoding.

export type WireMap = Map<unknown, unknown>;
export type WireValue = null | boolean | number | string | Uint8Array | WireValue[] | WireMap;

const FLOAT_MARK = Symbol("helixWireFloats");

interface FloatCarrier {
  [FLOAT_MARK]?: Set<unknown>;
}

/** Implements the `floatMarks` helper in the wire types module. */
export function floatMarks(container: object): Set<unknown> | undefined {
  return (container as FloatCarrier)[FLOAT_MARK];
}

/** Implements the `asMap` helper in the wire types module. */
export function asMap(value: unknown): WireMap | null {
  return value instanceof Map ? (value as WireMap) : null;
}

/** Implements the `asArray` helper in the wire types module. */
export function asArray(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null;
}

/** Checks whether the value is a record. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  return !Array.isArray(value) && !(value instanceof Map) && !(value instanceof Uint8Array);
}

/** Implements the `markFloatKeys` helper in the wire types module. */
export function markFloatKeys(container: object, keys: Iterable<unknown>): void {
  const existing = floatMarks(container);
  const marks = existing ?? new Set<unknown>();
  for (const key of keys) marks.add(key);
  if (marks.size === 0) return;
  Object.defineProperty(container, FLOAT_MARK, {
    value: marks,
    enumerable: false,
    configurable: true,
  });
}
