// Floor look/Art-pack records and status shapes described by the Phase 6 data model and consumed by
// the existing renderer Art-pack components. The live worker owns the files and child process.

export const FLOOR_STORE_FORMAT = 1;
export const FLOOR_SEND_FILE = "floor-send.json";
export const FLOOR_SENT_FILE = "floor-sent.json";
export const FLOOR_LOOK_FILE = "floor-look.json";
export const FLOOR_SEEN_FILE = "floor-seen.json";
export const FLOOR_PARTIAL_SUFFIX = ".partial";
export const FLOOR_CANCEL_SUFFIX = ".cancel";

export interface FloorLookSettings {
  showGearAs?: string;
  realNames?: boolean;
  realGearArt?: unknown;
  floorLook?: Record<string, unknown>;
  floorTools?: string;
  floorLiveJson?: string;
  focusArt?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface FloorReadiness {
  ready: boolean;
  canRead: boolean;
  missing: string[];
  tools: boolean;
  toolRoot: string | null;
  contract: number;
  python: boolean;
  liveJson: string | null;
  hxEditRes: boolean;
  usb: boolean;
}

export interface FloorPack {
  id: string;
  kind: string;
  state?: string;
  in_use?: boolean;
  pc?: Record<string, unknown>;
  floor?: Record<string, unknown>;
  source?: string;
  destination?: string;
  variant?: string;
}

export interface FloorPackDownload {
  variant: string;
  phase?: string;
  done: number;
  total: number;
  running: boolean;
  cancelled?: boolean;
  stop?: boolean;
  error?: string | null;
  count?: number;
  folder?: string;
}

export interface FloorTransfer {
  action: "send" | "look" | "status" | "plan";
  state: "idle" | "preparing" | "waiting-for-link" | "running" | "cancelling" | "resuming" | "done" | "error";
  progress?: Record<string, unknown>;
  recordPath?: string;
  error?: string;
}

export interface FloorRecord {
  format?: number;
  plan?: string;
  size?: number;
  written?: string;
  seconds?: number;
  pictures?: number | null;
  backgrounds?: number | null;
  scenes?: string[];
  captures?: Record<string, unknown>;
  packs?: Record<string, unknown>;
  names?: string;
  by?: string;
  [key: string]: unknown;
}

export interface FloorPackRow {
  id: string;
  kind?: string;
  in_use?: boolean;
  count?: number;
  pc?: Record<string, unknown>;
  floor?: Record<string, unknown>;
  mine?: Record<string, unknown>;
}

export interface FloorPackState {
  choice?: string;
  rows: FloorPackRow[];
  floor?: Record<string, unknown>;
  headline: { key: string; [key: string]: unknown };
  chip?: Record<string, unknown> | null;
  notes?: string[];
  can_send?: boolean;
  captures_ready?: boolean;
  restart?: boolean;
  sends?: Record<string, unknown>;
  connection?: Record<string, unknown>;
  art?: FloorPackDownload | null;
  transfer?: FloorTransfer | null;
  ready?: boolean;
  missing?: string[];
  pending?: boolean;
  partial?: boolean;
}

export interface FloorToolEvent {
  event: "progress" | "done" | "look" | "status" | "plan" | "error" | "cancelled";
  message?: string;
  [key: string]: unknown;
}
