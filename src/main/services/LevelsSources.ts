// Level source selection and small row/request projections used by the scan and record operations.

import type { NamMeasureOutput } from "../../domain/backend/nam";
import type { LevelGuitarStoreData, LevelRow, LevelSource } from "../../domain/backend/live/levels/types";
import { LevelError } from "../../domain/backend/live/levels/types";
import { isReadableListenWav } from "./LiveListenSource";
import type { LevelsRuntime } from "./LevelsRuntime";

/** Implements the `scanSnapshotMode` helper in the levels sources module. */
export function scanSnapshotMode(value: unknown): "all" | number {
  if (value === "all" || value === undefined || value === null) return "all";
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  return "all";
}

/** Resolves the scan source. */
export function resolveScanSource(runtime: LevelsRuntime, signal: string | null): LevelSource {
  const data = runtime.store.load();
  if (signal === "nam") return namSource(runtime, data);
  const requested = signal ? data.guitars.find((guitar) => guitar.id === signal) : undefined;
  if (signal && !requested) {
    throw new LevelError("That guitar recording is no longer available. Record it again or choose another.");
  }
  const guitar = requested ?? data.guitars.find((item) => item.id === data.last) ?? data.guitars.at(-1);
  if (!guitar) {
    if (runtime.findNamInput() !== null) return namSource(runtime, data);
    throw new LevelError("Record your guitar first: scans use your own playing as the test signal.");
  }
  if (!isReadableListenWav(guitar.file)) {
    throw new LevelError("The recorded guitar file is missing or unreadable. Record it again in Levels.");
  }
  return { kind: "guitar", path: guitar.file, name: guitar.name, start: 0, seconds: null, peak: null };
}

/** Implements the `namSource` helper in the levels sources module. */
function namSource(runtime: LevelsRuntime, data: LevelGuitarStoreData): LevelSource {
  const file = runtime.findNamInput();
  if (!file) throw new LevelError("NAM's input file was not found on this PC.");
  const last = data.guitars.find((guitar) => guitar.id === data.last);
  return {
    kind: "nam",
    path: file,
    name: "NAM input file",
    start: 64,
    seconds: 2,
    peak: last ? last.peak : null,
  };
}

/** Implements the `scanRow` helper in the levels sources module. */
export function scanRow(
  preset: number,
  setlist: number,
  name: string,
  snapshot: number,
  snapName: string,
  result: NamMeasureOutput,
  level: number | null,
): LevelRow {
  const lufs = typeof result.lufs === "number" && Number.isFinite(result.lufs) ? result.lufs : undefined;
  const peak = typeof result.peak === "number" && Number.isFinite(result.peak) ? result.peak : undefined;
  return {
    preset,
    setlist,
    name,
    snapshot,
    snapshots: [snapshot],
    snapName,
    snapNames: [snapName],
    ...(lufs !== undefined ? { lufs } : {}),
    ...(peak !== undefined ? { peak } : {}),
    ...(level !== null ? { level } : {}),
    note: result.ok ? "" : result["error"] ? String(result["error"]) : "Not measured",
    varies: null,
  };
}

/** Implements the `pad3` helper in the levels sources module. */
export function pad3(number: number): string {
  return String(number).padStart(3, "0");
}
