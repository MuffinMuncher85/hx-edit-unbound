// Server-message constructors for session code. The shared DTOs are looser than the demo's
// Python-shaped state, so the narrowing stays at this boundary.

import type { ServerMessage } from "../../../shared/protocol/messages";
import type { DemoLibraryView, DemoPresetState } from "./types";

export interface DspReading {
  used: number;
  budget: number;
  level: string;
}

/** Implements the `narrow` helper in the messages module. */
function narrow(message: unknown): ServerMessage {
  return message as ServerMessage;
}

/** Implements the `notice` helper in the messages module. */
export function notice(text: string): ServerMessage[] {
  return [{ type: "notice", text }];
}

/** Returns the state message. */
export function stateMessage(state: DemoPresetState): ServerMessage {
  return narrow({ type: "state", state });
}

/** Returns the catalog message. */
export function catalogMessage(catalog: unknown): ServerMessage {
  return narrow({ type: "catalog", catalog });
}

/** Returns the DSP message. */
export function dspMessage(dsp: DspReading[]): ServerMessage {
  return narrow({ type: "dsp", dsp });
}

/** Returns the look message. */
export function lookMessage(look: Record<string, unknown>): ServerMessage {
  return narrow({ type: "look", look });
}

/** Returns the library message. */
export function libraryMessage(library: DemoLibraryView): ServerMessage {
  return narrow({ type: "library", library });
}

/** Returns the floor message. */
export function floorMessage(floor: Record<string, unknown>): ServerMessage {
  return narrow({ type: "floor", floor });
}

/** Returns the tone message. */
export function toneMessage(tone: Record<string, unknown>): ServerMessage {
  return narrow({ type: "tone", tone });
}

/** Returns the session message. */
export function sessionMessage(kind: string, data: Record<string, unknown>): ServerMessage {
  return narrow({ type: "session", kind, data });
}

/** Returns the navigate message. */
export function navigateMessage(href: string): ServerMessage {
  return { type: "demoNavigate", href };
}

/** Returns the options message. */
export function optionsMessage(options: Record<string, unknown>): ServerMessage {
  return narrow({ type: "options", options });
}

/** Returns the pins message. */
export function pinsMessage(pins: string[]): ServerMessage {
  return { type: "pins", pins };
}

/** Returns the prefs message. */
export function prefsMessage(prefs: Record<string, unknown>): ServerMessage {
  return narrow({ type: "prefs", prefs });
}
