// Main snapshot-amp coordinator and its live-session port. The worker owns ordering/read-back; this adapter only
// translates the bound block and snapshot indexes to the existing live snapshot actions.

import type { LiveHost } from "../../../domain/backend/live";
import { snapValueAction, snapshotAction } from "../../../domain/backend/live/liveSnapshotActions";
import type { SessionBlock } from "../../../domain/backend/session/types";
import type { ServerMessage } from "../../../shared/protocol/messages";
import type { SnapshotAmpExpectation, SnapshotAmpPlan, SnapshotAmpResult } from "../../../shared/types/snapshotAmps";
import { SnapshotAmpWorker, type SnapshotAmpContext, type SnapshotAmpDevicePort } from "./SnapshotAmpWorker";

const AMP_BLOCKS = new Set(["HD2_AmpNAMLite", "HD2_AmpNAMPedal", "HD2_AmpNAMLite16", "HD2_AmpNAMLite14"]);

export interface SnapshotAmpRequest extends SnapshotAmpExpectation {
  dsp: number;
  id: string;
  plan: SnapshotAmpPlan;
  confirmed?: boolean;
}

/** Parses a renderer-facing snapshot-amp request without accepting partial plan rows. */
export function parseSnapshotAmpRequest(value: unknown): SnapshotAmpRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.presetId !== "string" || typeof record.loadContext !== "string") return null;
  if (typeof record.startingSnapshotId !== "string" || typeof record.id !== "string") return null;
  if (typeof record.dsp !== "number" || !Number.isInteger(record.dsp)) return null;
  if (record.snapshotEdits !== undefined && record.snapshotEdits !== "recall" && record.snapshotEdits !== "discard")
    return null;
  const plan = record.plan;
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return null;
  const raw = plan as Record<string, unknown>;
  if (!Array.isArray(raw.writes) || typeof raw.requiresConfirmation !== "boolean") return null;
  const writes = parseWrites(raw.writes);
  if (!writes) return null;
  return {
    presetId: record.presetId,
    loadContext: record.loadContext,
    startingSnapshotId: record.startingSnapshotId,
    dsp: record.dsp,
    id: record.id,
    confirmed: record.confirmed === true,
    ...(record.snapshotEdits === undefined ? {} : { snapshotEdits: record.snapshotEdits }),
    plan: {
      affectedSnapshots: writes.map((write) => write.snapshotId),
      writes,
      requiresConfirmation: raw.requiresConfirmation,
      restoreSnapshotId: typeof raw.restoreSnapshotId === "string" ? raw.restoreSnapshotId : undefined,
    },
  };
}

/** Accepts a complete list of snapshot ids and whole-number amp targets. */
function parseWrites(value: unknown[]): { snapshotId: string; ampNumber: number }[] | null {
  const writes: { snapshotId: string; ampNumber: number }[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null;
    const row = entry as { snapshotId?: unknown; ampNumber?: unknown };
    if (typeof row.snapshotId !== "string" || typeof row.ampNumber !== "number" || !Number.isInteger(row.ampNumber))
      return null;
    writes.push({ snapshotId: row.snapshotId, ampNumber: row.ampNumber });
  }
  return writes;
}

/** Live adapter: snapshot ids are the preset's zero-based snapshot indexes as strings. */
class LiveSnapshotAmpPort implements SnapshotAmpDevicePort {
  constructor(
    private readonly host: LiveHost,
    private readonly dsp: number,
    private readonly id: string,
  ) {}

  /** Returns the live preset/load context and current snapshot. */
  context(): SnapshotAmpContext {
    return {
      presetId: `${this.host.currentPreset.setlist}:${this.host.currentPreset.preset}`,
      loadContext: this.host.syncEpoch ?? "live",
      snapshotId: String(this.host.state.snapshot ?? 0),
    };
  }

  /** Returns every snapshot index the loaded preset owns. */
  snapshotIds(): readonly string[] {
    return this.host.state.snapshots.map((_, index) => String(index));
  }

  /** Reads the bound block's first (amp/slot) parameter from a snapshot record. */
  readAmp(snapshotId: string): number | null {
    const block = this.block();
    const param = this.param(block);
    const record = this.host.snapshotValues[Number(snapshotId)]?.[`${block?.dsp}:${block?.id ?? ""}`];
    const found = param ? record?.values[param] : undefined;
    return typeof found === "number" ? found : null;
  }

  /** Writes through the existing snapshot value action, which owns the blob and undo behavior. */
  writeAmp(
    snapshotId: string,
    ampNumber: number,
  ): { ok: true } | { ok: false; outcome: "refused" | "unknown"; detail: string } {
    const block = this.block();
    const param = this.param(block);
    if (!block || !param) return { ok: false, outcome: "refused", detail: "The amp block could not be resolved." };
    if (!AMP_BLOCKS.has(block.model))
      return { ok: false, outcome: "refused", detail: "Amp per snapshot is not available on this block." };
    if (
      !this.host.state.selected ||
      this.host.state.selected.dsp !== block.dsp ||
      this.host.state.selected.id !== block.id
    )
      return { ok: false, outcome: "refused", detail: "Select the amp block before editing its snapshots." };
    const messages = snapValueAction(this.host, block, { snapshot: Number(snapshotId), key: param, value: ampNumber });
    return messages[0]?.type === "notice"
      ? {
          ok: false,
          outcome: "refused",
          detail: String((messages[0] as { text?: unknown }).text ?? "Snapshot write refused."),
        }
      : { ok: true };
  }

  /** Recalls the starting snapshot; a failed recall leaves restored false for the result. */
  recall(snapshotId: string): boolean {
    const messages = snapshotAction(this.host, Number(snapshotId));
    return messages[0]?.type !== "notice";
  }

  /** Finds the block bound to this job in the current live state. */
  private block(): SessionBlock | null {
    return this.host.state.blocks.find((item) => item.dsp === this.dsp && item.id === this.id) ?? null;
  }

  /** Uses the first parameter, which is the NAM capture slot on supported amp models. */
  private param(block: SessionBlock | null): string | null {
    if (!block) return null;
    const names = Object.keys(block.values ?? {});
    return names[0] ?? null;
  }
}

/** Coordinates snapshot-amp work and emits a typed result for the renderer. */
export class SnapshotAmpService {
  constructor(
    private readonly worker = new SnapshotAmpWorker(),
    private readonly emit: (message: ServerMessage) => void = () => undefined,
  ) {}

  /** Runs a parsed request against the live host and emits its typed result. */
  execute(host: LiveHost, request: SnapshotAmpRequest, signal?: AbortSignal): SnapshotAmpResult {
    const port = new LiveSnapshotAmpPort(host, request.dsp, request.id);
    const result = this.worker.run(request.plan, request, request.confirmed === true, port, signal, (progress) =>
      this.emit({ type: "snapshotAmpProgress", progress }),
    );
    this.emit({ type: "snapshotAmp", result });
    return result;
  }
}
