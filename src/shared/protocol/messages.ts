// Messages the local backend (or the app) sends to a page: a typed discriminated union.

import type { BootConfig, WorkbenchOptions, WorkbenchPrefs } from "../types/app";
import type { Catalog } from "../types/catalog";
import type { PresetState } from "../types/preset";
import type { LibraryState } from "../types/library";
import type { FloorLookState } from "../types/floor";
import type { LevelsState } from "../types/levels";
import type { ToneTrayState } from "../types/tone3000";

export interface NoticeMessage {
  type: "notice";
  text: string;
}
export interface CatalogMessage {
  type: "catalog";
  catalog: Catalog;
}
export interface StateMessage {
  type: "state";
  state: PresetState;
}
export interface DspMessage {
  type: "dsp";
  dsp: Record<string, unknown>;
}
export interface DspCostsMessage {
  type: "dspCosts";
  costs: Record<string, number>;
}
export interface LookMessage {
  type: "look";
  look: Record<string, unknown> | null;
}
export interface FloorMessage {
  type: "floor";
  floor: FloorLookState | null;
}
export interface LibraryMessage {
  type: "library";
  library: LibraryState | null;
}
export interface SessionMessage {
  type: "session";
  kind: string;
  data?: Record<string, unknown> | null;
}
export interface ToneMessage {
  type: "tone";
  tone: ToneTrayState | null;
}
export interface OptionsMessage {
  type: "options";
  options: WorkbenchOptions;
}
export interface PinsMessage {
  type: "pins";
  pins: string[];
}
export interface UsageMessage {
  type: "usage";
  usage: unknown[];
}
export interface PreviewsMessage {
  type: "previews";
  previews: unknown[];
}
export interface ShownMessage {
  type: "shown";
  shown: boolean;
}
export interface PrefsMessage {
  type: "prefs";
  prefs: WorkbenchPrefs;
}
export interface DemoToneNavigateMessage {
  type: "demoNavigate";
  href: string;
}
export interface ToolClosedMessage {
  type: "toolClosed";
}
export interface LevelsMessage {
  type: "levels";
  levels: LevelsState;
}

export type ServerMessage =
  | NoticeMessage
  | CatalogMessage
  | StateMessage
  | DspMessage
  | DspCostsMessage
  | LookMessage
  | FloorMessage
  | LibraryMessage
  | SessionMessage
  | ToneMessage
  | OptionsMessage
  | PinsMessage
  | UsageMessage
  | PreviewsMessage
  | ShownMessage
  | PrefsMessage
  | DemoToneNavigateMessage
  | ToolClosedMessage
  | LevelsMessage;

export type ServerMessageType = ServerMessage["type"];

/** The static boot configuration the app injects as /api/boot.js. */
export interface BootScript {
  boot: BootConfig;
}
