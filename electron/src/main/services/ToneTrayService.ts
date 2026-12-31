// Live TONE3000 tray state and audition routing. A completed selection is played through the shared preview action,
// so store-capable firmware uses a temporary store number and IR firmware keeps its User IR preview path.

import { isRecord } from "../../domain/backend/catalog/catalogRecord";
import { randomUUID } from "node:crypto";
import type { LiveTrayPort } from "../../domain/backend/live/liveTypes";
import { sessionMessage, toneMessage } from "../../domain/backend/session/messages";
import type { ToneStatus } from "../../domain/backend/tone3000";
import type { ToneAudition } from "../../shared/types/tone3000";
import type { ServerMessage } from "../../shared/protocol/messages";
import { pickAction } from "./LiveSlotCaptureActions";
import type { LiveSlotService } from "./LiveSlotService";
import { captureVersionReference } from "./LiveSlotPermanent";
import {
  commitToneAudition,
  toneContextCurrent,
  tonePresetContext,
  tonePreviewAddress,
  toneReplaceCandidates,
} from "./ToneTrayPermanent";

interface TrayCapture {
  identity: string;
  name: string;
  title: string;
}

/** Keeps the one TONE3000 selection and lets the renderer preview or end it without owning device state. */
export class ToneTrayService implements LiveTrayPort {
  private capture: TrayCapture | null = null;
  private audition: ToneAudition | null = null;
  private profile: { modelId: number | null; name: string } = { modelId: null, name: "TONE3000 capture" };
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
    this.audition = null;
    this.profile = {
      modelId: typeof status.model_id === "number" ? status.model_id : null,
      name: String(status.model_name || name),
    };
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
    this.audition = null;
    this.said = `Added ${name} to the NAM library.`;
  }

  /** Handles the tray's preview, stop and status asks with the same preview path used by the library. */
  async handle(value: unknown): Promise<ServerMessage[]> {
    const doing = isRecord(value) ? value.do : undefined;
    if (doing === "preview") return this.startPreview();
    if (doing === "end") return this.endPreview();
    if (doing === "save" || doing === "replace") return this.commit(doing, value);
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
    if (this.ownsPreview()) {
      await this.freezeAudition();
      this.said = `Previewing ${this.capture.name}. Nothing is saved.`;
    } else if (this.slots.preview && this.slots.preview.identity !== this.capture.identity) {
      this.said = "The previous preview was ended, but the new one did not start.";
    } else this.said = noticeText(result) || "The preview did not start.";
    return [...result, ...this.trayMessages()];
  }

  /** Ends only this tray's preview and lets the shared preview action restore the block and clean its store slot. */
  private endPreview(): ServerMessage[] {
    if (!this.capture || !this.ownsPreview()) return this.trayMessages();
    const result = this.slots.endPreview();
    this.audition = null;
    this.said = "Preview ended.";
    return [...result, ...this.trayMessages()];
  }

  /** Whether the current preview still belongs to the TONE3000 selection this tray owns. */
  private ownsPreview(): boolean {
    return Boolean(this.capture && this.slots.preview?.identity === this.capture.identity);
  }

  /** Freezes the exact heard capture, profile, block, preset and temporary address for a later commit. */
  private async freezeAudition(): Promise<void> {
    const preview = this.slots.preview;
    const address = tonePreviewAddress(this.slots);
    if (!preview || !address || !this.capture) return;
    try {
      const capture = await captureVersionReference(this.slots, preview.identity, "original");
      this.audition = {
        auditionId: randomUUID(),
        capture,
        profile: this.profile,
        contentIdentity: capture.contentIdentity,
        targetBlock: { dsp: preview.dsp, id: preview.id },
        presetContext: tonePresetContext(this.slots),
        previewAddress: address,
      };
    } catch {
      this.audition = null;
    }
  }

  /** Commits the frozen audition, leaving the preview intact on any refusal, failure or unknown result. */
  private async commit(doing: "save" | "replace", value: unknown): Promise<ServerMessage[]> {
    const audition = this.audition;
    if (!audition || !this.ownsPreview()) {
      this.said = "Preview a TONE3000 tone before saving it.";
      return [...this.slots.notice(this.said), ...this.trayMessages()];
    }
    if (!toneContextCurrent(this.slots, audition)) {
      this.said = "The selected block or preset changed; preview the tone again before saving.";
      return [...this.slots.notice(this.said), ...this.trayMessages()];
    }
    const result = await commitToneAudition(this.slots, audition, doing, value);
    const saved = result.some(
      (message) =>
        message.type === "captureTransfer" &&
        (message.outcome.state === "confirmed" || message.outcome.state === "unchanged"),
    );
    if (saved && !this.slots.preview) this.audition = null;
    this.said = saved
      ? "Saved on the Floor. The preview was ended and its temporary copy cleaned."
      : noticeText(result) || "The capture was not saved.";
    return [...result, ...this.trayMessages()];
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
        can_save: !!(this.audition && toneContextCurrent(this.slots, this.audition)),
        replace: toneReplaceCandidates(this.slots, this.audition),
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
