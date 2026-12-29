// Pure preset and snapshot naming rules: allowed text, pending names and a name box's submit value.

export const WORKBENCH_NAME_LIMITS = Object.freeze({ preset: 16, snapshot: 10 });

export function workbenchNameTyped(text: unknown, limit: number): string {
  return String(text == null ? "" : text)
    .replace(/[^\x20-\x7e]/g, "")
    .slice(0, limit);
}

export function workbenchNameDone(text: unknown, before: unknown, limit: number): string | null {
  const name = workbenchNameTyped(text, limit).replace(/\s+$/, "");
  return name && name !== String(before == null ? "" : before).replace(/\s+$/, "") ? name : null;
}

export interface PendingName {
  key: string;
  name: string;
}

export function workbenchPendingNamed(
  key: string | null | undefined,
  name: unknown,
  stored: unknown,
): PendingName | null {
  const clean = String(name == null ? "" : name).replace(/\s+$/, "");
  return !key || !clean || clean === String(stored == null ? "" : stored).replace(/\s+$/, "")
    ? null
    : { key, name: clean };
}

export function workbenchPendingHere(pending: PendingName | null | undefined, key: string): PendingName | null {
  return pending && key && pending.key === key ? pending : null;
}
