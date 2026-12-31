// Pure Level safety and layout analysis: which final outputs and active inputs a preset has, and
// which lane-B/controller shapes the Level workflow must refuse before touching the unit.

import type { LivePresetState } from "../liveTypes";
import type { SessionBlock } from "../../session/types";
import { LevelError } from "./types";

export interface LevelInput {
  dsp: number;
  id: "inputA" | "inputB";
  route: number;
}

type StateLike = Pick<LivePresetState, "blocks" | "topology">;

/** Implements the `blockAt` helper in the analysis module. */
function blockAt(state: StateLike, dsp: number, id: string): SessionBlock | undefined {
  return state.blocks.find((block) => block.dsp === dsp && block.id === id);
}

/** Implements the `routeOf` helper in the analysis module. */
function routeOf(block: SessionBlock | undefined): number | null {
  return typeof block?.input === "number" ? block.input : typeof block?.output === "number" ? block.output : null;
}

/** Final output paths measured by Levels. Path 1 is final only when it takes another path's output. */
export function finalOutputs(state: StateLike): number[] {
  const first = blockAt(state, 0, "outputA")?.output;
  const intoSecond = first === 2 || first === 3 || first === 4;
  const secondPlays =
    intoSecond ||
    ["inputA", "inputB"].some((name) => {
      const input = blockAt(state, 1, name)?.input;
      return input !== undefined && input !== null && input !== 0;
    });
  const outputs: number[] = [];
  if (typeof first === "number" && !intoSecond) outputs.push(0);
  const secondOutput = blockAt(state, 1, "outputA")?.output;
  if (typeof secondOutput === "number" && secondPlays) outputs.push(1);
  return outputs;
}

/** Implements the `activeInputs` helper in the analysis module. */
export function activeInputs(state: StateLike): LevelInput[] {
  const inputs: LevelInput[] = [];
  for (const block of state.blocks) {
    if (block.id !== "inputA" && block.id !== "inputB") continue;
    const route = routeOf(block);
    if (route === null || route === 0) continue;
    inputs.push({ dsp: block.dsp, id: block.id, route });
  }
  return inputs;
}

/** The reason lane B is unsupported, or null when path A is the only measured output path. */
export function ownOutputBReason(state: StateLike): string | null {
  for (const dsp of [0, 1]) {
    const word = state.topology[dsp];
    if (typeof word !== "string" || !word.includes("B") || word.endsWith("J")) continue;
    const plays =
      dsp === 0 ? true : finalOutputs(state).includes(1) || activeInputs(state).some((input) => input.dsp === 1);
    if (plays) {
      return (
        `Lane B of path ${dsp + 1} has an output of its own. Level measures and changes ` +
        "output A only, so it leaves this preset alone."
      );
    }
  }
  return null;
}

/** Validate the preset before a scan route is installed. */
export function scanPreflight(state: StateLike): { outputs: number[]; inputs: LevelInput[] } {
  const reason = ownOutputBReason(state);
  if (reason) throw new LevelError(reason);
  const outputs = finalOutputs(state);
  if (outputs.length === 0) throw new LevelError("This preset has no final output to measure.");
  const inputs = activeInputs(state);
  if (inputs.length === 0) throw new LevelError("This preset has no input to play the test signal into.");
  return { outputs, inputs };
}

/** Refuse an Apply target that cannot be levelled safely. */
export function applyTargetReason(state: StateLike): string | null {
  const reason = ownOutputBReason(state);
  if (reason) return reason;
  return finalOutputs(state).length === 0 ? "This preset has no final output to level." : null;
}

/** Implements the `snapshotNumbers` helper in the analysis module. */
export function snapshotNumbers(count: number, mode: "all" | number | null | undefined): number[] {
  if (mode === "all" || mode === null || mode === undefined) {
    return Array.from({ length: count }, (_, index) => index + 1);
  }
  if (typeof mode === "boolean") return mode ? [1] : Array.from({ length: count }, (_, index) => index + 1);
  const wanted = Math.max(1, Math.min(count, Math.trunc(mode)));
  return Array.from({ length: wanted }, (_, index) => index + 1);
}
