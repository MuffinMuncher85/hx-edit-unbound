// App-level boot and workbench option DTOs.

export interface BootConfig {
  demo: boolean;
  live: boolean;
}

export interface LiveStatus {
  live?: boolean;
  model?: string;
  setlist?: number;
  preset?: number;
  name?: string;
  modified?: boolean;
  changed?: boolean;
  error?: string;
  [key: string]: unknown;
}

export interface WorkbenchOptions {
  layout?: string;
  menuBar?: boolean;
  scenePin?: boolean;
  [key: string]: unknown;
}

export interface WorkbenchPrefs {
  levels?: Record<string, unknown>;
  [key: string]: unknown;
}
