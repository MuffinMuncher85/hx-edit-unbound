// Preset, signal-chain and edit-buffer value objects shared by the renderer and the domain layer.

interface BlockRef {
  dsp: number;
  id: string;
}

export interface Block extends BlockRef {
  model?: string;
  position?: number;
  path?: number;
  stereo?: boolean;
  enabled?: boolean;
  slot?: number;
  input?: number;
  output?: number;
  values?: Record<string, number>;
  [key: string]: unknown;
}

interface Snapshot {
  index?: number;
  name?: string;
  [key: string]: unknown;
}

export interface PresetRef {
  setlist: number;
  number: number;
  name?: string;
}

export interface PresetState {
  blocks: Block[];
  selected?: BlockRef | null;
  values?: Record<string, number>;
  preset?: PresetRef | null;
  snapshots?: Snapshot[];
  tempo?: number;
  undoAt?: number;
  undoSize?: number;
  looking?: Record<string, unknown> | null;
  epoch?: string;
  revision?: number;
  liveTrace?: boolean;
  [key: string]: unknown;
}
