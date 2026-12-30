// A manually advanced clock for live-session timeout tests.

import type { LiveClock } from '../../../src/domain/backend/live/liveTypes';

export class FakeClock implements LiveClock {
  seconds = 0;

  /** Returns the manually advanced time in seconds. */
  nowSeconds(): number {
    return this.seconds;
  }

  /** Advances the clock as a synchronous wait would. */
  sleepSeconds(seconds: number): void {
    this.seconds += seconds;
  }

  /** Moves the clock forward without running any timers. */
  advance(seconds: number): void {
    this.seconds += seconds;
  }
}
