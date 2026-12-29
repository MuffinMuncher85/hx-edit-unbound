// Pure selection and click-timing rules: pick feedback, add-to-selection waits, repeat choices and scene settling.

import { workbenchAdded } from "../history/pending";
import type { PendingBlock, PendingChange } from "../history/pending";

export const WORKBENCH_ADD_SELECT_MS = 6000;

export interface SelectionRef {
  dsp: number;
  id: string;
}

export interface AddRequest {
  dsp: number;
  lane: number;
  place: number;
  symbol?: string;
  slot?: number;
  [key: string]: unknown;
}

export interface AddFollow extends AddRequest {
  was: SelectionRef | null;
  preset: string;
  until: number;
}

export interface SelectionState {
  selected?: SelectionRef | null;
  preset?: { setlist: number; number: number } | null;
  blocks?: PendingBlock[];
}

export interface PickHold {
  dsp: number;
  id: string;
  from: SelectionRef[];
  until: number;
}

/** Returns the workbench preset key. */
export const workbenchPresetKey = (state: SelectionState | null | undefined): string =>
  state && state.preset ? `${state.preset.setlist}:${state.preset.number}` : "";

/** Implements the `workbenchAddFollow` helper in the selection module. */
export function workbenchAddFollow(add: AddRequest, state: SelectionState | null | undefined, now: number): AddFollow {
  return {
    dsp: add.dsp,
    lane: add.lane,
    place: add.place,
    symbol: add.symbol,
    slot: add.slot,
    was: state && state.selected ? { dsp: state.selected.dsp, id: state.selected.id } : null,
    preset: workbenchPresetKey(state),
    until: now + WORKBENCH_ADD_SELECT_MS,
  };
}

/** Implements the `workbenchAddSelect` helper in the selection module. */
export function workbenchAddSelect(
  follow: AddFollow | null | undefined,
  state: SelectionState | null | undefined,
  namEngine: string,
  now: number,
): { select: SelectionRef | null; done: boolean } {
  if (!follow || !state) return { select: null, done: !follow };
  const sel = state.selected || null;
  const key = workbenchPresetKey(state);
  const made = workbenchAdded(state.blocks, follow as unknown as PendingChange, namEngine);
  if (made && sel && sel.dsp === made.dsp && sel.id === made.id) return { select: null, done: true };
  const was = follow.was;
  const moved = !!sel && !(was && sel.dsp === was.dsp && sel.id === was.id);
  if ((key && follow.preset && key !== follow.preset) || moved || now > follow.until)
    return { select: null, done: true };
  return made
    ? { select: { dsp: made.dsp as number, id: made.id as string }, done: true }
    : { select: null, done: false };
}

export const WORKBENCH_PICK_HOLD_MS = 2500;

/** Implements the `workbenchPicked` helper in the selection module. */
export function workbenchPicked(
  pick: PickHold | null | undefined,
  selected: SelectionRef | null | undefined,
  blocks: readonly PendingBlock[] | null | undefined,
  now: number,
): { pick: PickHold | null; selected: SelectionRef | null | undefined } {
  if (!pick) return { pick: null, selected };
  /** Implements the `is` helper in the selection module. */
  const is = (a: SelectionRef | null | undefined, b: { dsp?: number; id?: unknown } | null | undefined): boolean =>
    !!a && !!b && a.dsp === b.dsp && a.id === b.id;
  const there = (Array.isArray(blocks) ? blocks : []).some((block) => is(pick, block));
  const before = (pick.from || []).some((from) => is(from, selected));
  if (is(selected, pick) || !there || now > pick.until || (selected && !before)) return { pick: null, selected };
  return { pick, selected: { dsp: pick.dsp, id: pick.id } };
}

/** Implements the `workbenchPick` helper in the selection module. */
export function workbenchPick(
  block: SelectionRef,
  held: PickHold | null | undefined,
  hxSelected: SelectionRef | null | undefined,
  now: number,
): PickHold {
  const from = held ? (held.from || []).concat([{ dsp: held.dsp, id: held.id }]) : [hxSelected || null];
  return {
    dsp: block.dsp,
    id: block.id,
    from: from.filter((entry): entry is SelectionRef => !!entry).slice(-6),
    until: now + WORKBENCH_PICK_HOLD_MS,
  };
}

export const WORKBENCH_SWAP_REPEAT_MS = 1500;
export const WORKBENCH_SCENE_SETTLE_MS = 700;

export interface SceneTrack {
  key: string;
  sig: string;
  since: number;
}

/** Implements the `workbenchSceneSettled` helper in the selection module. */
export function workbenchSceneSettled(
  track: SceneTrack | null | undefined,
  key: string,
  sig: string,
  now: number,
): { settled: boolean; track: SceneTrack } {
  if (!track || track.key !== key || track.sig !== sig) return { settled: false, track: { key, sig, since: now } };
  return { settled: now - track.since >= WORKBENCH_SCENE_SETTLE_MS, track };
}

export const WORKBENCH_DOUBLE_MS = 500;

export interface ClickTrack {
  key: string;
  at: number;
}

/** Implements the `workbenchSecondClick` helper in the selection module. */
export function workbenchSecondClick(
  last: ClickTrack | null | undefined,
  key: string,
  now: number,
): { double: boolean; last: ClickTrack | null } {
  if (last && last.key === key && now - last.at >= 0 && now - last.at <= WORKBENCH_DOUBLE_MS) {
    return { double: true, last: null };
  }
  return { double: false, last: { key, at: now } };
}

export interface SwapAsked extends SelectionRef {
  at: number;
  symbol?: string;
  stereo?: boolean;
  slot?: number;
}

export interface SwapChoice {
  symbol?: string;
  stereo?: boolean;
  slot?: number;
}

/** Implements the `workbenchSwapRepeat` helper in the selection module. */
export function workbenchSwapRepeat(
  asked: SwapAsked | null | undefined,
  block: SelectionRef | null | undefined,
  choice: SwapChoice | null | undefined,
  now: number,
): boolean {
  return (
    !!asked &&
    !!block &&
    !!choice &&
    asked.dsp === block.dsp &&
    asked.id === block.id &&
    now - asked.at < WORKBENCH_SWAP_REPEAT_MS &&
    (choice.symbol
      ? asked.symbol === choice.symbol && (asked.stereo ?? null) === (choice.stereo ?? null)
      : asked.slot === choice.slot)
  );
}
