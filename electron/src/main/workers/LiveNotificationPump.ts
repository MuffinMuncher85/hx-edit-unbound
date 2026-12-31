// The short-cadence notify-stream pump for the USB worker; it only drains notifications and reports raised messages.

import type { ServerMessage } from "../../shared/protocol/messages";
import { notice } from "../../domain/backend/session/messages";

interface LiveNotificationPumpOptions {
  poll: () => ServerMessage[];
  emit: (messages: ServerMessage[]) => void;
  intervalMs?: number;
}

export class LiveNotificationPump {
  private timer: ReturnType<typeof setInterval> | null = null;
  private announced = false;

  /** Initializes the notification pump with its poll function and message emitter. */
  constructor(private readonly options: LiveNotificationPumpOptions) {}

  /** Starts the pump if it is not already running. */
  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.tick(), this.options.intervalMs ?? 20);
  }

  /** Stops the pump and its timer. */
  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  /** Polls the session once and forwards any messages the unit changes produced. */
  private tick(): void {
    try {
      const messages = this.options.poll();
      if (messages.length > 0) this.options.emit(messages);
      this.announced = false;
    } catch {
      if (this.announced) return;
      this.announced = true;
      this.options.emit(notice("The Helix notifications are not arriving; live sync is retrying."));
    }
  }
}
