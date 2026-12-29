// A/B Hear playback: play the kept original then pedal pair, updating the page's listening status.

import { LISTEN_SIDES, type ListenRenders } from "./LiveListenSource";
import type { LiveListenService } from "./LiveListenService";

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Implements the `playListenPair` helper in the live listen playback module. */
export function playListenPair(
  service: LiveListenService,
  identity: string,
  key: string,
  renders: ListenRenders,
  cache: string,
): void {
  service.player.stop();
  const token = ++service.playToken;
  service.track(runPlayback(service, token, identity, key, renders, cache));
}

/** Runs the playback. */
async function runPlayback(
  service: LiveListenService,
  token: number,
  identity: string,
  key: string,
  renders: ListenRenders,
  cache: string,
): Promise<void> {
  try {
    await playSides(service, token, identity, key, renders, cache);
  } catch (error) {
    if (token !== service.playToken) return;
    service.listening = { id: identity, key, error: errorText(error), running: false };
    service.notify();
  } finally {
    if (token === service.playToken) service.player.stop();
  }
}

/** Implements the `playSides` helper in the live listen playback module. */
async function playSides(
  service: LiveListenService,
  token: number,
  identity: string,
  key: string,
  renders: ListenRenders,
  cache: string,
): Promise<void> {
  for (const which of LISTEN_SIDES) {
    if (token !== service.playToken || service.closed) return;
    service.listening = {
      id: identity,
      key,
      running: false,
      which,
      playing: which,
      source: service.listenSource ?? "",
    };
    service.notify();
    await service.player.play(renders.path(cache, which));
  }
  if (token !== service.playToken) return;
  service.listening = null;
  service.notify();
}
