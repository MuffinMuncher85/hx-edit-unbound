// Pure chain geometry and labels for the Workbench's two DSP paths and their eight places each.

export const WORKBENCH_PLACES = 8;
export const WORKBENCH_INTO_PATH_2: Readonly<Record<number, readonly string[]>> = Object.freeze({
  2: ["A"],
  3: ["B"],
  4: ["A", "B"],
});
export const WORKBENCH_DROP_REACH = 44;

export interface BlockRefLike {
  dsp?: number;
  id?: string;
}

/** Checks whether two values refer to the same block. */
export function sameBlock(a: BlockRefLike | null | undefined, b: BlockRefLike | null | undefined): boolean {
  return !!a && !!b && a.dsp === b.dsp && a.id === b.id;
}

export interface ChainSlot {
  dsp: number;
  lane: number;
  place: number;
  x: number;
  y: number;
}

export interface ChainBlock {
  dsp: number;
  id: string;
  position?: number;
  path?: number;
  model?: string;
  input?: number;
  output?: number;
  values?: Record<string, number>;
  enabled?: boolean;
  slot?: number;
  [key: string]: unknown;
}

export interface ChainNameLists {
  inputs?: unknown[];
  outputs?: unknown[];
}

export interface ChainEndpoint {
  block: ChainBlock;
  name: string;
}

export interface ChainPath {
  dsp: number;
  input: ChainEndpoint | null;
  output: ChainEndpoint | null;
  a: (ChainBlock | null)[];
  b: (ChainBlock | null)[] | null;
  from: number | null;
  to: number | null;
  split: ChainBlock | null;
  join: ChainBlock | null;
  inputB: ChainEndpoint | null;
  outputB: ChainEndpoint | null;
  empty: boolean;
}

export interface ChainShape {
  laneB: boolean;
  split: boolean;
  join: boolean;
}

/** Implements the `workbenchNearestSlot` helper in the chain module. */
export function workbenchNearestSlot(
  slots: readonly ChainSlot[] | null | undefined,
  x: number,
  y: number,
  reach: number = WORKBENCH_DROP_REACH,
): { dsp: number; lane: number; place: number } | null {
  let best: ChainSlot | null = null;
  let bestDistance = Infinity;
  for (const slot of Array.isArray(slots) ? slots : []) {
    const dx = Math.abs(x - slot.x);
    const dy = Math.abs(y - slot.y);
    if (dx >= reach || dy >= reach) continue;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = slot;
    }
  }
  return best ? { dsp: best.dsp, lane: best.lane, place: best.place } : null;
}

/** Returns the workbench name. */
export function workbenchName(list: unknown, code: unknown): string {
  if (!Number.isInteger(code)) return "";
  const index = code as number;
  const name =
    Array.isArray(list) && typeof list[index] === "string"
      ? (list[index] as string)
      : index === 0
        ? "None"
        : `Input ${index}`;
  return name.replace(/\s*\(.*\)\s*$/, "").trim();
}

/** Implements the `workbenchShape` helper in the chain module. */
export function workbenchShape(word: unknown): ChainShape | null {
  if (
    typeof word !== "string" ||
    !/^S?AB?J?$/.test(word) ||
    (word.includes("J") && !word.includes("B")) ||
    (word.startsWith("S") && !word.includes("B"))
  )
    return null;
  const laneB = word.includes("B");
  return { laneB, split: laneB && word.startsWith("S"), join: laneB && word.endsWith("J") };
}

/** Implements the `workbenchPaths` helper in the chain module. */
export function workbenchPaths(
  blocks: readonly ChainBlock[] | null | undefined,
  names: ChainNameLists = {},
  topology: readonly unknown[] = [],
): ChainPath[] {
  const all = Array.isArray(blocks) ? blocks : [];
  const inputs = names.inputs || [];
  const outputs = names.outputs || [];
  /** Implements the `find` operation. */
  const find = (dsp: number, id: string): ChainBlock | null =>
    all.find((block) => block.dsp === dsp && block.id === id) || null;
  const first = find(0, "outputA");
  const fed = WORKBENCH_INTO_PATH_2[first?.output ?? 0] || [];
  const paths: ChainPath[] = [];
  for (const dsp of [0, 1]) paths.push(buildPath(all, dsp, inputs, outputs, fed, find, topology));
  return paths;
}

/** Builds the path. */
function buildPath(
  all: readonly ChainBlock[],
  dsp: number,
  inputs: unknown[],
  outputs: unknown[],
  fed: readonly string[],
  find: (dsp: number, id: string) => ChainBlock | null,
  topology: readonly unknown[],
): ChainPath {
  const chain = all.filter(
    (block) =>
      block.dsp === dsp &&
      /^(block\d{1,2}|pending)$/.test(block.id) &&
      Number.isInteger(block.position) &&
      (block.position as number) >= 0 &&
      (block.position as number) < WORKBENCH_PLACES,
  );
  const a: (ChainBlock | null)[] = Array(WORKBENCH_PLACES).fill(null);
  const b: (ChainBlock | null)[] = Array(WORKBENCH_PLACES).fill(null);
  for (const block of chain) (block.path === 1 ? b : a)[block.position as number] = block;
  const inputA = find(dsp, "inputA");
  const inputB = find(dsp, "inputB");
  const outputA = find(dsp, "outputA");
  const outputB = find(dsp, "outputB");
  const split = find(dsp, "split");
  const join = find(dsp, "join");
  const fromPath1 = dsp === 1 ? fed : [];
  const shape = workbenchShape(topology[dsp]);
  /** Implements the `gap` helper in the chain module. */
  const gap = (block: ChainBlock | null, fallback: number): number =>
    block && Number.isInteger(block.position)
      ? Math.min(WORKBENCH_PLACES, Math.max(0, block.position as number))
      : fallback;
  const { laneB, ownInput, ownOutput } = pathShape(shape, b, inputB, fromPath1, outputB, join);
  let splitAt = ownInput ? 0 : gap(split, 0);
  let joinAt = ownOutput ? WORKBENCH_PLACES : gap(join, WORKBENCH_PLACES);
  b.forEach((block, place) => {
    if (!block) return;
    splitAt = Math.min(splitAt, place);
    joinAt = Math.max(joinAt, place + 1);
  });
  if (joinAt < splitAt) joinAt = splitAt;
  /** Returns the input name. */
  const inputName = (block: ChainBlock): string => {
    if (dsp === 1 && fromPath1.includes(block.id === "inputB" ? "B" : "A")) return "Path 1";
    return workbenchName(inputs, block.input);
  };
  return {
    dsp,
    input: inputA ? { block: inputA, name: inputName(inputA) } : null,
    output: outputA ? { block: outputA, name: workbenchName(outputs, outputA.output) } : null,
    a,
    b: laneB ? b : null,
    from: laneB ? splitAt : null,
    to: laneB ? joinAt : null,
    split: laneB && !ownInput ? split : null,
    join: laneB && !ownOutput ? join : null,
    inputB: laneB && ownInput && inputB ? { block: inputB, name: inputName(inputB) } : null,
    outputB: laneB && ownOutput && outputB ? { block: outputB, name: workbenchName(outputs, outputB.output) } : null,
    empty: !chain.length,
  };
}

/** Implements the `pathShape` helper in the chain module. */
function pathShape(
  shape: ChainShape | null,
  b: (ChainBlock | null)[],
  inputB: ChainBlock | null,
  fromPath1: readonly string[],
  outputB: ChainBlock | null,
  join: ChainBlock | null,
): { laneB: boolean; ownInput: boolean; ownOutput: boolean } {
  if (shape) {
    return {
      laneB: shape.laneB || b.some(Boolean),
      ownInput: shape.laneB && !shape.split,
      ownOutput: shape.laneB && !shape.join,
    };
  }
  const ownInput = !!inputB && ((inputB.input ?? 0) > 0 || fromPath1.includes("B"));
  const laneB = b.some(Boolean) || ownInput;
  const joinAt =
    join && Number.isInteger(join.position)
      ? Math.min(WORKBENCH_PLACES, Math.max(0, join.position as number))
      : WORKBENCH_PLACES;
  const ownOutput = laneB && !!outputB && (outputB.output ?? 0) > 0 && joinAt >= WORKBENCH_PLACES;
  return { laneB, ownInput, ownOutput };
}

/** Implements the `workbenchSplitNote` helper in the chain module. */
export function workbenchSplitNote(
  split: ChainBlock | null | undefined,
  format: (key: string, value: unknown) => string,
): string {
  if (!split) return "";
  const values = split.values || {};
  if (split.model === "HD2_AppDSPFlowSplitY") {
    const even = [values.BalanceA, values.BalanceB].every(
      (value) => typeof value !== "number" || Math.abs(value - 0.5) < 0.005,
    );
    return even
      ? "evenly to lanes A and B"
      : `A ${format("BalanceA", values.BalanceA)}, B ${format("BalanceB", values.BalanceB)}`;
  }
  if (split.model === "HD2_AppDSPFlowSplitAB")
    return typeof values.RouteTo === "number" ? format("RouteTo", values.RouteTo) : "";
  if (split.model === "HD2_AppDSPFlowSplitXOver")
    return typeof values.Frequency === "number" ? "at " + format("Frequency", values.Frequency) : "";
  if (split.model === "HD2_AppDSPFlowSplitDyn")
    return typeof values.Threshold === "number" ? "over " + format("Threshold", values.Threshold) : "";
  return "";
}

/** Implements the `workbenchNodeGaps` helper in the chain module. */
export function workbenchNodeGaps(path: ChainPath | null | undefined, which: string): number[] {
  if (!path || !path.b || !(which === "split" ? path.split : path.join)) return [];
  const used = path.b.map((block, place) => (block ? place : null)).filter((place): place is number => place !== null);
  const gaps: number[] = [];
  for (let k = 0; k <= WORKBENCH_PLACES; k++) {
    const ok =
      which === "split"
        ? (!used.length || k <= Math.min(...used)) && k < (path.to as number)
        : (!used.length || k >= Math.max(...used) + 1) && k > (path.from as number);
    if (ok) gaps.push(k);
  }
  return gaps;
}

/** Implements the `workbenchMixNote` helper in the chain module. */
export function workbenchMixNote(join: ChainBlock | null | undefined): string {
  if (!join || !join.values) return "";
  /** Implements the `level` helper in the chain module. */
  const level = (value: unknown): string =>
    typeof value === "number" ? (Math.round(value * 10) / 10).toFixed(1).replace("-", "−") + " dB" : "?";
  return `A ${level(join.values["A Level"])}, B ${level(join.values["B Level"])}`;
}

export const WORKBENCH_NOTE_GAP = 20;
export const WORKBENCH_NOTE_LEAST = 40;

/** Implements the `workbenchNoteRoom` helper in the chain module. */
export function workbenchNoteRoom(side: string, x: number, width: number, tag?: number): number {
  const room = Math.floor(side === "split" ? x - WORKBENCH_NOTE_GAP + (tag || 0) : width - x - WORKBENCH_NOTE_GAP);
  return room >= WORKBENCH_NOTE_LEAST ? room : 0;
}
