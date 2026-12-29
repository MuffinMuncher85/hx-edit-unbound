// Pure optimistic-chain rules: show a requested move, add or remove until a reading from HX Edit confirms it.

export interface PendingBlock {
  dsp?: number;
  id?: string;
  model?: string;
  position?: number;
  path?: number;
  enabled?: boolean;
  slot?: number;
  [key: string]: unknown;
}

export interface PendingChange {
  action?: string;
  dsp: number;
  id?: string;
  place: number;
  lane: number;
  to?: number;
  block?: PendingBlock | null;
  symbol?: string;
  slot?: number;
  [key: string]: unknown;
}

/** Implements the `workbenchPending` helper in the pending module. */
export function workbenchPending(
  blocks: readonly PendingBlock[] | null | undefined,
  pending: PendingChange | null | undefined,
  namEngine: string,
): { blocks: readonly PendingBlock[]; settled: boolean } {
  const all = Array.isArray(blocks) ? blocks : [];
  if (!pending) return { blocks: all, settled: true };
  /** Implements the `chain` helper in the pending module. */
  const chain = (block: PendingBlock): boolean => /^block\d{1,2}$/.test(String(block.id));
  /** Implements the `at` helper in the pending module. */
  const at = (block: PendingBlock): boolean =>
    block.dsp === pending.dsp && chain(block) && block.position === pending.place && block.path === pending.lane;
  if (pending.action === "move") return movePending(all, pending);
  if (pending.action === "remove") {
    if (!all.some((block) => block.dsp === pending.dsp && block.id === pending.id))
      return { blocks: all, settled: true };
    return { blocks: all.filter((block) => !(block.dsp === pending.dsp && block.id === pending.id)), settled: false };
  }
  if (pending.action === "add") {
    const model = pending.slot && !pending.symbol ? namEngine : pending.symbol;
    const there = all.find(at);
    if (workbenchAdded(all, pending, namEngine)) return { blocks: all, settled: true };
    const shown: PendingBlock = {
      dsp: pending.dsp,
      id: there ? there.id : "pending",
      model,
      position: pending.place,
      path: pending.lane,
      enabled: true,
      ...(pending.slot ? { slot: pending.slot } : {}),
    };
    return {
      blocks: there ? all.map((block) => (block === there ? { ...block, ...shown } : block)) : all.concat([shown]),
      settled: false,
    };
  }
  return { blocks: all, settled: true };
}

/** Moves the pending. */
function movePending(
  all: readonly PendingBlock[],
  pending: PendingChange,
): { blocks: readonly PendingBlock[]; settled: boolean } {
  /** Implements the `chain` helper in the pending module. */
  const chain = (block: PendingBlock): boolean => /^block\d{1,2}$/.test(String(block.id));
  const to = Number.isInteger(pending.to) ? (pending.to as number) : pending.dsp;
  const across = to !== pending.dsp;
  /** Implements the `there` helper in the pending module. */
  const there = (block: PendingBlock): boolean =>
    block.dsp === to && chain(block) && block.position === pending.place && block.path === pending.lane;
  const block = all.find((entry) => entry.dsp === pending.dsp && entry.id === pending.id);
  const was = block || pending.block;
  if (!was) return { blocks: all, settled: true };
  const arrived = all.some((entry) => entry !== block && there(entry) && entry.model === was.model);
  if (
    across
      ? arrived && !(block && block.model === was.model)
      : arrived || (block && block.position === pending.place && block.path === pending.lane)
  ) {
    return { blocks: all, settled: true };
  }
  const moved: PendingBlock = {
    ...was,
    dsp: to,
    position: pending.place,
    path: pending.lane,
    ...(across ? { id: "pending" } : {}),
  };
  const rest = all.filter((entry) => entry !== block && !(across && there(entry)));
  return {
    blocks: !across && block ? all.map((entry) => (entry === block ? moved : entry)) : rest.concat([moved]),
    settled: false,
  };
}

// The block an add asked for, once a reading shows it at its place with the model asked for, else null.
export function workbenchAdded(
  blocks: readonly PendingBlock[] | null | undefined,
  add: PendingChange | null | undefined,
  namEngine: string,
): PendingBlock | null {
  if (!add) return null;
  const model = add.slot && !add.symbol ? namEngine : add.symbol;
  return (
    (Array.isArray(blocks) ? blocks : []).find(
      (block) =>
        block &&
        block.dsp === add.dsp &&
        /^block\d{1,2}$/.test(String(block.id)) &&
        block.position === add.place &&
        block.path === add.lane &&
        block.model === model &&
        (!add.slot || block.slot === add.slot),
    ) || null
  );
}
