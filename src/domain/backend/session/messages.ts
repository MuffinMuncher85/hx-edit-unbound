// Server-message constructors for session code. The shared DTOs are looser than the demo's
// Python-shaped state, so the narrowing stays at this boundary.

import type { ServerMessage } from "../../../shared/protocol/messages";
import type { DemoLibraryView, DemoPresetState } from "./types";

export interface DspReading {
  used: number;
  budget: number;
  level: string;
}

function narrow(message: unknown): ServerMessage {
  return message as ServerMessage;
}

export function notice(text: string): ServerMessage[] {
  return [{ type: "notice", text }];
}

export function stateMessage(state: DemoPresetState): ServerMessage {
  return narrow({ type: "state", state });
}

export function catalogMessage(catalog: unknown): ServerMessage {
  return narrow({ type: "catalog", catalog });
}

export function dspMessage(dsp: DspReading[]): ServerMessage {
  return narrow({ type: "dsp", dsp });
}

export function lookMessage(look: Record<string, unknown>): ServerMessage {
  return narrow({ type: "look", look });
}

export function libraryMessage(library: DemoLibraryView): ServerMessage {
  return narrow({ type: "library", library });
}

export function floorMessage(floor: Record<string, unknown>): ServerMessage {
  return narrow({ type: "floor", floor });
}

export function toneMessage(tone: Record<string, unknown>): ServerMessage {
  return narrow({ type: "tone", tone });
}

export function sessionMessage(kind: string, data: Record<string, unknown>): ServerMessage {
  return narrow({ type: "session", kind, data });
}

export function navigateMessage(href: string): ServerMessage {
  return { type: "demoNavigate", href };
}

export function optionsMessage(options: Record<string, unknown>): ServerMessage {
  return narrow({ type: "options", options });
}

export function pinsMessage(pins: string[]): ServerMessage {
  return { type: "pins", pins };
}

export function prefsMessage(prefs: Record<string, unknown>): ServerMessage {
  return narrow({ type: "prefs", prefs });
}
