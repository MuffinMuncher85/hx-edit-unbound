// Metronome values are meaningful only while their preset identity and load context still match.

export type MetronomeSource = "global" | "preset" | "unsupported";
export type MetronomeStatus = "fresh" | "reading" | "unsaved" | "unavailable";

export interface MetronomeState {
  presetId: string;
  loadContext: string;
  source: MetronomeSource;
  beats: number | null;
  accent: boolean | null;
  status: MetronomeStatus;
  pendingChange?: { beats: number; accent: boolean };
}
