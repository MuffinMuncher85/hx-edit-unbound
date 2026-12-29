// Pure setlist navigation: labels, counts and when to ask HX Edit's list back to the loaded setlist.

export const WORKBENCH_BACK_MS = 3000;
export const WORKBENCH_BACK_TRIES = 5;

export interface BackAskInput {
  looking: unknown;
  loaded: unknown;
  shown: unknown;
  now: number;
  askedAt?: number;
  tries?: { word: string; count: number };
  force?: boolean;
}

export interface BackAskTries {
  word: string;
  count: number;
}

/** Implements the `workbenchBackAsk` helper in the setlists module. */
export function workbenchBackAsk(s: BackAskInput): { ask: boolean; tries: BackAskTries } {
  const tries: BackAskTries = s.tries && typeof s.tries === "object" ? s.tries : { word: "", count: 0 };
  if (s.looking !== null && s.looking !== undefined) return { ask: false, tries };
  if (!Number.isInteger(s.loaded) || !Number.isInteger(s.shown) || s.shown === s.loaded) {
    return { ask: false, tries };
  }
  const word = `${String(s.shown)}>${String(s.loaded)}`;
  const mine = word === tries.word ? tries : { word, count: 0 };
  if (!s.force && ((s.askedAt && s.now - s.askedAt < WORKBENCH_BACK_MS) || mine.count >= WORKBENCH_BACK_TRIES)) {
    return { ask: false, tries: mine };
  }
  return { ask: true, tries: { word, count: mine.count + 1 } };
}

/** Returns the workbench setlist name. */
export function workbenchSetlistName(names: unknown, index: unknown): string {
  const name =
    Array.isArray(names) && typeof names[index as number] === "string" ? (names[index as number] as string).trim() : "";
  return name || (Number.isInteger(index) ? `Setlist ${(index as number) + 1}` : "");
}

/** Returns the workbench setlist count. */
export function workbenchSetlistCount(names: unknown): string {
  if (!Array.isArray(names) || !names.length) return "";
  const used = names.filter((name) => !/^new preset$/i.test(String(name || "").trim())).length;
  return used ? String(used) : "empty";
}
