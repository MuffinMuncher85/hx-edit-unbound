// Renderer helpers for the Workbench Amp-per-snapshot panel: derive compatible rows from the inspector state and
// send one task-shaped plan to Main. The panel never performs a write itself.

import {
  planCopySnapshotAmp,
  planDisableSnapshotAmps,
  planSingleSnapshotAmp,
} from "../../../domain/backend/firmware/snapshotAmpPlan";
import { versionsForBlock } from "../../../domain/backend/firmware/captureNumbering";
import type { SnapshotAmpPlan } from "../../../shared/types/snapshotAmps";
import type { CaptureKind, NamBlockSymbol } from "../../../shared/types/floorFirmware";
import type { Block } from "../../../shared/types/preset";
import type { InspectorParam, InspectorState } from "../models";

const LITE_MODELS = new Set(["HD2_AmpNAMLite", "HD2_AmpNAMPedal", "HD2_AmpNAMLite16", "HD2_AmpNAMLite14"]);

interface SnapshotAmpRow {
  index: number;
  name: string;
  ampNumber: number | null;
}

interface SnapshotAmpChoice {
  slot: number;
  name: string;
}

export interface SnapshotAmpView {
  current: number;
  rows: SnapshotAmpRow[];
  choices: SnapshotAmpChoice[];
}

/** Builds the available amp rows/choices, or null when this block does not offer Amp per snapshot. */
export function snapshotAmpView(
  block: Block | null,
  params: InspectorParam[],
  state: InspectorState | null,
): SnapshotAmpView | null {
  if (!block || !state || !LITE_MODELS.has(String(block.model))) return null;
  const param = params[0]?.id ?? Object.keys(state.values ?? {})[0] ?? "";
  const snapshots = state.snapshots || [];
  const current = state.snapshot ?? 0;
  const rows = snapshots.map((name, index) => {
    const found = state.assign?.snapshots?.[index]?.values?.[param];
    const value = index === current && typeof state.values?.[param] === "number" ? state.values[param] : found;
    return { index, name, ampNumber: typeof value === "number" ? value : null };
  });
  const seen = new Set<number>();
  const choices: SnapshotAmpChoice[] = [];
  const allowed = new Set(versionsForBlock(block.model as NamBlockSymbol));
  const pool: { capture: NonNullable<InspectorState["captures"]>[number]; kind: CaptureKind }[] = [
    ...(state.captures || []).map((capture) => ({ capture, kind: "original" as const })),
    ...(state.versionCaptures || []).map((capture) => ({ capture, kind: captureVersion(capture) })),
  ];
  for (const { capture, kind } of pool) {
    if (!allowed.has(kind)) continue;
    if (typeof capture.slot !== "number" || !Number.isInteger(capture.slot) || seen.has(capture.slot)) continue;
    if (capture.slot < 1 || capture.slot > 128) continue;
    seen.add(capture.slot);
    choices.push({ slot: capture.slot, name: String(capture.name || `Model ${capture.slot}`) });
  }
  return { current, rows, choices: choices.sort((left, right) => left.slot - right.slot) };
}

/** Reads the version suffix of a Floor version-capture id. */
function captureVersion(capture: NonNullable<InspectorState["versionCaptures"]>[number]): CaptureKind {
  const suffix = String(capture.id ?? "")
    .split(":")
    .at(-1);
  if (suffix === "pedal" || suffix === "light16" || suffix === "light14") return suffix;
  return "original";
}

/** Builds the task-shaped request Main's snapshot-amp parser accepts. */
function snapshotAmpRequest(
  block: Block,
  state: InspectorState,
  plan: SnapshotAmpPlan,
  confirmed: boolean,
): Record<string, unknown> {
  const preset = state.preset;
  return {
    dsp: block.dsp,
    id: block.id,
    presetId: preset ? `${preset.setlist}:${preset.number}` : "",
    loadContext: String((state as { epoch?: unknown }).epoch ?? ""),
    startingSnapshotId: String(state.snapshot ?? 0),
    plan,
    confirmed,
    type: "snapshot-amp",
  };
}

/** Plans and sends one single, all, copy or off action through the existing inspector ask channel. */
export class SnapshotAmpService {
  constructor(
    private readonly ask: (name: string, value: unknown) => void,
    private readonly state: InspectorState,
  ) {}

  /** Sets one snapshot's amp, restoring the player's current snapshot afterward. */
  setOne(view: SnapshotAmpView, block: Block, snapshotId: string, ampNumber: number): void {
    const assignments = view.rows.flatMap((row) =>
      row.ampNumber === null
        ? []
        : [{ snapshotId: String(row.index), snapshotName: row.name, ampNumber: row.ampNumber }],
    );
    const plan = planSingleSnapshotAmp(String(view.current), snapshotId, ampNumber, assignments);
    this.send(block, plan, false);
  }

  /** Copies one amp to every snapshot after the panel's confirmation. */
  copyAll(view: SnapshotAmpView, block: Block, ampNumber: number): void {
    const plan = planCopySnapshotAmp(
      view.rows.map((row) => String(row.index)),
      ampNumber,
    );
    this.send(block, plan, true);
  }

  /** Turns Amp per snapshot off while choosing the amp that remains. */
  turnOff(view: SnapshotAmpView, block: Block, ampNumber: number): void {
    const assignments = view.rows.flatMap((row) =>
      row.ampNumber === null
        ? []
        : [{ snapshotId: String(row.index), snapshotName: row.name, ampNumber: row.ampNumber }],
    );
    const plan = planDisableSnapshotAmps(ampNumber, String(view.current), assignments);
    this.send(block, plan, plan.requiresConfirmation);
  }

  /** Sends the plan only after the action has been explicitly chosen. */
  private send(block: Block, plan: SnapshotAmpPlan, confirmed: boolean): void {
    this.ask("snapAmp", snapshotAmpRequest(block, this.state, plan, confirmed));
  }
}
