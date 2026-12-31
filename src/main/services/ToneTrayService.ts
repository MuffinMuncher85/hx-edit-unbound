// Live TONE3000 tray state and audition routing. A completed selection is played through the shared preview action,
// so store-capable firmware uses a temporary store number and IR firmware keeps its User IR preview path.

import { isRecord } from "../../domain/backend/catalog/catalogRecord";
import type { LiveTrayPort } from "../../domain/backend/live/liveTypes";
import { sessionMessage, toneMessage } from "../../domain/backend/session/messages";
import type { ToneStatus } from "../../domain/backend/tone3000";
import type { ServerMessage } from "../../shared/protocol/messages";
import { pickAction } from "./LiveSlotCaptureActions";
import type { LiveSlotService } from "./LiveSlotService";

interface TrayCapture {
  identity: string;
  name: string;
  title: string;
}

/** Keeps the one TONE3000 selection and lets the renderer preview or end it without owning device state. */
export class ToneTrayService implements LiveTrayPort {
  private capture: TrayCapture | null = null;
  private said = "";

  constructor(private readonly slots: LiveSlotService) {}

  /** Adopts a successful TONE3000 selection, then auditions it on the selected NAM block. */
  async selectionSettled(value: Record<string, unknown>): Promise<ServerMessage[]> {
    const status = value as ToneStatus;
    const messages: ServerMessage[] = [toneMessage(status)];
    if (!status.done || status.error || status.cancelled || typeof status.identity !== "string" || !status.identity) {
      return messages;
    }
    const name = String(status.model_name || status.tone_name || "TONE3000 capture");
    this.capture = { identity: status.identity, name, title: String(status.tone_name || name) };
    this.said = `Added ${name} to the NAM library.`;
    return [...messages, ...(await this.startPreview())];
  }

  /** Replays the last successful selection after a hardware lease reopened, without starting a new preview. */
  restore(status: Record<string, unknown>): void {
    if (status.done !== true || status.error || status.cancelled) return;
    const identity = status.identity;
    if (typeof identity !== "string" || !identity) return;
    const name = String(status.model_name || status.tone_name || "TONE3000 capture");
    this.capture = { identity, name, title: String(status.tone_name || name) };
    this.said = `Added ${name} to the NAM library.`;
  }

  /** Handles the tray's preview, stop and status asks with the same preview path used by the library. */
  async handle(value: unknown): Promise<ServerMessage[]> {
    const doing = isRecord(value) ? value.do : undefined;
    if (doing === "preview") return this.startPreview();
    if (doing === "end") return this.endPreview();
    if (doing === "status" || doing === "keep") return this.trayMessages();
    return this.slots.notice("That TONE3000 tray action is not available in this live session yet.");
  }

  /** Starts the chosen capture preview, or explains why this preset cannot audition it. */
  private async startPreview(): Promise<ServerMessage[]> {
    if (!this.capture) {
      this.said = "Choose a tone on TONE3000 first.";
      return this.trayMessages();
    }
    if (this.ownsPreview()) return this.trayMessages();
    if (!this.slots.auditionBlock()) {
      this.said = "Select a NAM block in the chain first; the preview plays on it.";
      return this.trayMessages();
    }
    this.said = `Previewing ${this.capture.name}...`;
    const result = await pickAction(this.slots, this.capture.identity);
    if (this.ownsPreview()) this.said = `Previewing ${this.capture.name}. Nothing is saved.`;
    else if (this.slots.preview && this.slots.preview.identity !== this.capture.identity) {
      this.said = "The previous preview was ended, but the new one did not start.";
    } else this.said = noticeText(result) || "The preview did not start.";
    return [...result, ...this.trayMessages()];
  }

  /** Ends only this tray's preview and lets the shared preview action restore the block and clean its store slot. */
  private endPreview(): ServerMessage[] {
    if (!this.capture || !this.ownsPreview()) return this.trayMessages();
    const result = this.slots.endPreview();
    this.said = "Preview ended.";
    return [...result, ...this.trayMessages()];
  }

  /** Whether the current preview still belongs to the TONE3000 selection this tray owns. */
  private ownsPreview(): boolean {
    return Boolean(this.capture && this.slots.preview?.identity === this.capture.identity);
  }

  /** Publishes the session tray snapshot the Workbench projects into its typed view model. */
  private trayMessages(): ServerMessage[] {
    const block = this.slots.auditionBlock();
    const selected = this.slots.selectedBlock();
    const active = this.ownsPreview();
    const pedal = selected ? String(selected.model) === "HD2_AmpNAMPedal" : false;
    return [
      sessionMessage("tone", {
        tray: this.capture ? [this.trayItem(active, pedal)] : [],
        trial: active && this.capture ? this.capture.identity : null,
        preview: active,
        target: block ? { dsp: block.dsp, id: block.id } : null,
        choices: block ? [{ dsp: block.dsp, id: block.id, pedal, enabled: block.enabled !== false }] : [],
        ask: false,
        none: !block,
        bound: !!block,
        free_slots: [],
        tone: this.capture ? { title: this.capture.title, profiles: [], profile: null } : null,
        said: this.said,
        busy: false,
        can_retry: false,
      }),
    ];
  }

  /** One tray item matches the renderer's playing item while its trial is active. */
  private trayItem(active: boolean, pedal: boolean): Record<string, unknown> {
    return {
      state: "ready",
      ...(active && this.capture ? { trial: this.capture.identity } : {}),
      name: this.capture?.name ?? "TONE3000 capture",
      kept: true,
      ...(pedal ? { gear: "pedal" } : {}),
    };
  }
}

/** Returns the last notice result for an unsuccessful preview, without inventing success. */
function noticeText(messages: ServerMessage[]): string {
  return messages
    .filter((message) => message.type === "notice")
    .map((message) => message.text)
    .join(" ");
}
