// Metronome values are meaningful only while their preset identity and load context still match.

type MetronomeSource = "global" | "preset" | "unsupported";
type MetronomeStatus = "fresh" | "reading" | "unsaved" | "unavailable";

export interface MetronomeState {
  presetId: string;
  loadContext: string;
  source: MetronomeSource;
  beats: number | null;
  accent: boolean | null;
  status: MetronomeStatus;
  pendingChange?: { beats: number; accent: boolean };
}

type MetronomeResult = "confirmed" | "unchanged" | "refused" | "unknown" | "cancelled";

export interface MetronomeOutcome {
  result: MetronomeResult;
  state?: MetronomeState;
  reason?: string;
}
