// The NAM sidecar contract. Only PyTorch/NumPy/SciPy conversion, optimization, audition rendering and
// loudness measurement stay in Python; the rest of the backend calls these jobs through this interface.

export interface NamConvertInput {
  files: string[];
  workspace: string;
  converter?: string;
  firstSlot?: number;
  namOnly?: boolean;
  [key: string]: unknown;
}

export interface NamConvertOutput {
  paths?: string[];
  entries?: unknown[];
  [key: string]: unknown;
}

export interface NamOptimizeInput {
  fitter: string;
  capture: string;
  source: string;
  version: string;
  output?: string;
  converter?: string;
  /** The older light trainer: a layer count and a step count instead of a version key. */
  layers?: number;
  steps?: number;
  [key: string]: unknown;
}

export interface NamOptimizeOutput {
  path?: string;
  converter?: string;
  [key: string]: unknown;
}

export interface NamToolsDownloadInput {
  converter?: string;
  [key: string]: unknown;
}

export interface NamToolsOutput {
  running?: boolean;
  done?: boolean;
  error?: string;
  cancelled?: boolean;
  text?: string;
  step?: number;
  steps?: number;
  [key: string]: unknown;
}

export interface NamRenderInput {
  fitter: string;
  capture: string;
  version: string;
  source: string;
  out: string;
  start?: number;
  seconds?: number;
  peak?: number | null;
  [key: string]: unknown;
}

export interface NamRenderOutput {
  originalLufs?: number;
  pedalLufs?: number;
  difference?: number;
  [key: string]: unknown;
}

export interface NamMeasureInput {
  diPath: string;
  start?: number;
  seconds?: number;
  peak?: number;
  [key: string]: unknown;
}

export interface NamMeasureOutput {
  lufs?: number;
  peak?: number;
  [key: string]: unknown;
}

export interface NamLevelReadyInput {
  [key: string]: unknown;
}

export interface NamLevelReadyOutput {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

export interface NamLevelRecordInput {
  seconds?: number;
  keepPath?: string;
  [key: string]: unknown;
}

export interface NamLevelRecordOutput {
  ok: boolean;
  peak?: number;
  playing?: number;
  kept?: boolean;
  path?: string;
  error?: string;
  [key: string]: unknown;
}

export interface NamJobProgress {
  jobId: string;
  stage?: string;
  percent?: number;
  message?: string;
  [key: string]: unknown;
}

export interface NamJobOptions {
  jobId?: string;
  onProgress?: (progress: NamJobProgress) => void;
}

export interface INamProcessor {
  convert(input: NamConvertInput, options?: NamJobOptions): Promise<NamConvertOutput>;
  optimize(input: NamOptimizeInput, options?: NamJobOptions): Promise<NamOptimizeOutput>;
  render(input: NamRenderInput, options?: NamJobOptions): Promise<NamRenderOutput>;
  measure(input: NamMeasureInput, options?: NamJobOptions): Promise<NamMeasureOutput>;
  levelReady(input?: NamLevelReadyInput, options?: NamJobOptions): Promise<NamLevelReadyOutput>;
  levelRecord(input: NamLevelRecordInput, options?: NamJobOptions): Promise<NamLevelRecordOutput>;
  toolsDownload(input: NamToolsDownloadInput, options?: NamJobOptions): Promise<NamToolsOutput>;
  cancel(jobId: string): void;
  dispose(): Promise<void>;
}
