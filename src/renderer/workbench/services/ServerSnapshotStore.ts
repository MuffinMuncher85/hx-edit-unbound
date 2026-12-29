// The provider-scoped snapshot of the local backend's messages. The store applies typed server messages and notifies
// subscribers; components and domain services read this object instead of reaching for window globals.

import type { ServerMessage } from "../../../shared/protocol/messages";
import type { BootConfig, WorkbenchOptions } from "../../../shared/types/app";
import type { Catalog } from "../../../shared/types/catalog";
import type { FloorLookState } from "../../../shared/types/floor";
import type { LibraryState } from "../../../shared/types/library";
import type { PresetState } from "../../../shared/types/preset";
import type { ToneTrayState } from "../../../shared/types/tone3000";

export const SERVER_FIELDS = [
  "catalog",
  "state",
  "dsp",
  "dspCosts",
  "look",
  "floor",
  "library",
  "session",
  "tone",
  "notice",
  "options",
] as const;

export interface ServerSnapshot {
  catalog: Catalog | null;
  state: PresetState | null;
  dsp: Record<string, unknown> | null;
  dspCosts: Record<string, number>;
  look: Record<string, unknown> | null;
  floor: FloorLookState | null;
  library: LibraryState | null;
  session: unknown;
  tone: ToneTrayState | null;
  notice: string;
  options: WorkbenchOptions;
  pins: string[];
  usage: unknown[];
  previews: unknown[];
  visible: boolean;
  toneTray: ToneTrayState | null;
}

export type SnapshotListener = (snapshot: ServerSnapshot) => void;

/** Implements the `emptySnapshot` helper in the server snapshot store module. */
export function emptySnapshot(visible: boolean): ServerSnapshot {
  return {
    catalog: null,
    state: null,
    dsp: null,
    dspCosts: {},
    look: null,
    floor: null,
    library: null,
    session: null,
    tone: null,
    notice: "",
    options: {},
    pins: [],
    usage: [],
    previews: [],
    visible,
    toneTray: null,
  };
}

export class ServerSnapshotStore {
  private snapshot: ServerSnapshot;
  private readonly listeners = new Set<SnapshotListener>();

  /** Initializes the ServerSnapshotStore instance and its dependencies. */
  constructor(options: { visible: boolean }) {
    this.snapshot = emptySnapshot(options.visible);
  }

  /** Returns the current value. */
  get current(): ServerSnapshot {
    return this.snapshot;
  }

  /** Implements the `subscribe` helper in the server snapshot store module. */
  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Applies the message. */
  applyMessage(message: unknown): void {
    if (!message || typeof message !== "object") return;
    this.apply(message as Partial<ServerMessage> & Record<string, unknown>);
    for (const listener of Array.from(this.listeners)) listener(this.snapshot);
  }

  /** Implements the `apply` operation. */
  private apply(message: Record<string, unknown>): void {
    switch (message.type) {
      case "notice":
        this.snapshot.notice = String(message.text || "");
        return;
      case "pins":
        this.snapshot.pins = stringList(message.pins);
        return;
      case "usage":
        this.snapshot.usage = array(message.usage);
        return;
      case "previews":
        this.snapshot.previews = array(message.previews);
        return;
      case "dspCosts":
        this.snapshot.dspCosts = record(message.costs);
        return;
      case "shown":
        this.snapshot.visible = message.shown === true;
        return;
      case "session":
        this.applySession(message);
        return;
      case "options":
        this.snapshot.options = record(message.options);
        return;
      case "catalog":
        this.snapshot.catalog = (message.catalog as Catalog | null) ?? null;
        return;
      case "state":
        this.snapshot.state = (message.state as PresetState | null) ?? null;
        return;
      case "dsp":
        this.snapshot.dsp = (message.dsp as Record<string, unknown> | null) ?? null;
        return;
      case "look":
        this.snapshot.look = (message.look as Record<string, unknown> | null) ?? null;
        return;
      case "floor":
        this.snapshot.floor = (message.floor as FloorLookState | null) ?? null;
        return;
      case "library":
        this.snapshot.library = (message.library as LibraryState | null) ?? null;
        return;
      case "tone":
        this.snapshot.tone = (message.tone as ToneTrayState | null) ?? null;
        return;
      default:
        return;
    }
  }

  /** Applies the session. */
  private applySession(message: Record<string, unknown>): void {
    if (message.kind === "tone") this.snapshot.toneTray = (message.data as ToneTrayState | null) || null;
    else if (message.kind === "toneEnded") this.snapshot.toneTray = null;
  }
}

/** Implements the `stringList` helper in the server snapshot store module. */
function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** Implements the `array` helper in the server snapshot store module. */
function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Implements the `record` helper in the server snapshot store module. */
function record(value: unknown): Record<string, number> {
  return value && typeof value === "object" ? (value as Record<string, number>) : {};
}

/** The app's boot configuration from /api/boot.js. */
export type AppBootConfig = BootConfig;
