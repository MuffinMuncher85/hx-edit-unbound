// TONE3000's tray: what the page chose on the site and where each tone is now (getting ready, ready, on the Floor).
// The window's own session pushes {kind: "tone"}; this service projects it into the view's typed view model.

import type { Block } from "../../../shared/types/preset";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import { workbenchSlotCount } from "../../../domain/workbench";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { BlockFactsService } from "./BlockFactsService";
import { choiceView, itemView, ownBlockOf, same, trayEmptyText } from "./Tone3000ViewModels";
import type { ToneChoice, ToneTray } from "./Tone3000ViewModels";

export type { ToneChoice, ToneItem } from "./Tone3000ViewModels";

export interface Tone3000Deps {
  server: ServerSnapshot;
  dispatch: (action: unknown) => void;
  view: () => WorkbenchViewState;
  demo: boolean;
  blockFacts: BlockFactsService;
  ask: (name: string, value?: unknown) => void;
  toolShown: () => string;
  toolPopped: () => boolean;
}

export class Tone3000Service {
  private shownTray = "";
  private readonly deps: Tone3000Deps;

  constructor(deps: Tone3000Deps) {
    this.deps = deps;
  }

  resetShown(): void {
    this.shownTray = "";
  }

  previewNow(): { tone: string; block: Block | null; kept: boolean; trial: unknown; free: number[] } | null {
    const tray = this.deps.server.toneTray as ToneTray | null;
    if (!tray || !tray.preview || !this.deps.server.state || this.deps.toolShown() !== "tone") return null;
    const playing = (tray.tray || []).find((item) => item.state === "ready" && item.trial === tray.trial);
    if (!playing) return null;
    const target =
      tray.target && this.deps.server.state
        ? this.ownBlock(
            (this.deps.server.state.blocks || []).find((block) => same(block, tray.target)) || null,
            tray.target as ToneChoice,
          )
        : null;
    return {
      tone: playing.name || "",
      block: target,
      kept: !!playing.kept,
      trial: tray.trial,
      free: Array.isArray(tray.free_slots) ? tray.free_slots : [],
    };
  }

  previewKey(): unknown[] | null {
    const preview = this.previewNow();
    return preview
      ? [
          preview.tone,
          preview.block && [preview.block.dsp, preview.block.id],
          preview.kept,
          preview.trial,
          preview.free[0],
          this.deps.toolPopped(),
        ]
      : null;
  }

  toneTarget(always?: boolean): Block | null {
    const tray = this.deps.server.toneTray as ToneTray | null;
    const target = (always || this.deps.view().full === "tone") && tray ? tray.target : null;
    if (!target || !this.deps.server.state) return null;
    return this.ownBlock(
      (this.deps.server.state.blocks || []).find((block) => same(block, target)) || null,
      target as ToneChoice,
    );
  }

  ownBlock(block: Block | null, choice: ToneChoice | null | undefined): Block | null {
    return ownBlockOf(this.deps, block, choice);
  }

  floorUsed(): number {
    const state = this.deps.server.state as {
      captures?: unknown;
      irs?: unknown;
      otherCaptures?: unknown;
    } | null;
    return workbenchSlotCount(state?.captures, state?.irs, state?.otherCaptures).used;
  }

  floorFree(): number {
    return Math.max(0, 127 - this.floorUsed());
  }

  buildTrayData(): Record<string, unknown> {
    const t = (this.deps.server.toneTray || { tray: [] }) as ToneTray;
    const all = t.tray || [];
    const free = Array.isArray(t.free_slots) ? t.free_slots : [];
    const playing = all.find((item) => item.state === "ready" && item.trial === t.trial) || null;
    const items = all.filter((item) => item !== playing);
    const aim = this.toneTarget(true);
    const choices = t.choices || [];
    const tone = t.tone || null;
    const profiles = tone && Array.isArray(tone.profiles) ? tone.profiles : [];
    const choiceViews = choices.map((choice) => choiceView(this.deps, choice, t));
    const itemViews = items.map((item) => itemView(item, this.deps));
    const groups = [
      ["Getting ready", (v: { state?: string }) => v.state === "getting" || v.state === "failed"],
      ["Heard this session", (v: { state?: string }) => v.state === "ready"],
      [this.deps.demo ? "In this demo" : "On the Floor", (v: { state?: string }) => v.state === "floor"],
    ]
      .map(([title, test]) => ({ title, items: itemViews.filter(test as (v: { state?: string }) => boolean) }))
      .filter((group) => group.items.length);
    const noChoiceNote = t.none
      ? "This preset has no NAM block: add one to hear a tone here."
      : !choices.length
        ? "Looking at the preset’s NAM blocks…"
        : "";
    const emptyText = !all.length ? trayEmptyText(t, aim, this.deps) : "";
    return {
      playing: playing
        ? {
            name: playing.name,
            iconUrls: this.deps.blockFacts.captureUrls({ icon: playing.icon }),
            kept: !!playing.kept,
            where: aim ? this.deps.blockFacts.title(aim) + ", Path " + (aim.dsp + 1) : "the NAM block",
          }
        : null,
      tone: tone
        ? {
            title: tone.title,
            profiles: profiles.map((profile, index) => ({
              id: profile.id,
              name: profile.name || "Profile " + (index + 1),
            })),
            profile: Number.isInteger(tone.profile) ? tone.profile : null,
          }
        : null,
      choices: choiceViews,
      noChoiceNote,
      ask: !!t.ask,
      target: !!t.target,
      hasPlayBlock: !!t.none === false && choices.length > 0,
      said: t.said || "",
      busy: !!t.busy,
      replace: Array.isArray(t.replace) ? t.replace : [],
      canRetry: !!t.can_retry,
      offerPreview: !!(tone && !playing && t.bound && !t.busy),
      offerPage: !!tone,
      groups,
      emptyText,
      text: t.text && !t.said ? t.text : "",
      freeSlots: free,
      freeFirst: free.length ? free[0] : null,
      floorFree: this.floorFree(),
      trial: t.trial,
    };
  }

  publish(): void {
    if (this.deps.view().full !== "tone") return;
    this.deps.dispatch({
      type: "ui",
      patch: { toneView: this.buildTrayData(), toneStatus: this.deps.server.tone || {} },
    });
  }

  refresh(): void {
    if (this.deps.view().full === "tone") this.publish();
  }
}
