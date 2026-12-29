// The DemoSessionService TonePort surface for a ToneSession: choose/cancel return page messages
// and status is always the serialisable snapshot.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { notice, toneMessage } from "../session/messages";
import type { TonePort } from "../session/types";
import type { ToneSession, ToneStatus } from "./session";

export class ToneSessionPort implements TonePort {
  constructor(private readonly session: ToneSession) {}

  choose(): ServerMessage[] {
    const started = this.session.choose();
    const status = this.session.status;
    if (started) return [toneMessage(status)];
    return [...notice(status.error || "TONE3000 could not be started."), toneMessage(status)];
  }

  cancel(): ServerMessage[] {
    this.session.cancel();
    return [toneMessage(this.session.status)];
  }

  get status(): ToneStatus {
    return this.session.status;
  }
}
