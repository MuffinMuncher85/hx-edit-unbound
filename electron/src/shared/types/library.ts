// NAM capture and User IR library DTOs.

interface CaptureItem {
  id?: string;
  name?: string;
  slot?: number;
  kind?: string;
  [key: string]: unknown;
}

interface IrSlot {
  slot: number;
  name?: string;
  id?: string;
  [key: string]: unknown;
}

export interface LibraryState {
  captures?: CaptureItem[];
  irs?: IrSlot[];
  rows?: unknown[];
  groups?: unknown[];
  pictures?: Record<string, unknown>;
  [key: string]: unknown;
}
