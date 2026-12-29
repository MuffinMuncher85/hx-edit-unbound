// TONE3000's tray: what the page chose on the site and where each tone is now (getting ready, ready, on the Floor).
// The window's own session pushes {kind: "tone"}; this service projects it into the view's typed view model.

import type { Block } from "../../../shared/types/preset";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import { workbenchSlotCount } from "../../../domain/workbench";
import type { LibraryState } from "../../../shared/types/library";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { BlockFactsService } from "./BlockFactsService";

interface ToneItem {
  state?: string;
  trial?: unknown;
  name?: string;
  icon?: string;
  kept?: boolean;
  slot?: number;
  gear?: string;
  text?: string;
}

interface ToneChoice {
  dsp: number;
  id: string;
  name?: string;
  enabled?: boolean;
  pedal?: boolean;
  own?: number;
}

interface ToneTray {
  tray?: ToneItem[];
  free_slots?: number[];
  choices?: ToneChoice[];
  tone?: { title?: string; profiles?: Array<{ id?: unknown; name?: string }>; profile?: number } | null;
  target?: { dsp: number; id: string } | null;
  trial?: unknown;
  none?: boolean;
  ask?: boolean;
  said?: string;
  busy?: boolean;
  replace?: unknown[];
  can_retry?: boolean;
  bound?: boolean;
  text?: string;
  [key: string]: unknown;
}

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
    if (!block || block.slot !== 128) return block;
    const tray = this.deps.server.toneTray as ToneTray | null;
    const c = ((tray && tray.choices) || []).find((entry) => same(entry, block)) || choice;
    return c && Number.isInteger(c.own) && c.own !== 128 ? { ...block, slot: c.own } : block;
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
    const choiceViews = choices.map((choice) => this.choiceView(choice, aim, t));
    const itemViews = items.map((item) => this.itemView(item));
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
    const emptyText = !all.length ? this.emptyText(t, aim) : "";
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

  private choiceView(choice: ToneChoice, aim: Block | null, tray: ToneTray): Record<string, unknown> {
    const block = this.ownBlock(
      (this.deps.server.state?.blocks || []).find((entry) => same(entry, choice)) || null,
      choice,
    );
    const on = !!tray.target && same(choice, tray.target);
    const name = block ? this.deps.blockFacts.title(block) : choice.name || "NAM";
    return {
      dsp: choice.dsp,
      id: choice.id,
      on,
      enabled: choice.enabled !== false,
      pedal: !!choice.pedal,
      name,
      pictures: block ? this.deps.blockFacts.pictures(block) : this.deps.blockFacts.captureUrls({}),
      path: "Path " + (choice.dsp + 1),
      title: choice.pedal
        ? "NAM Pedal block: plays pedal versions only"
        : on
          ? "The preview plays on this block"
          : "Play the preview on " +
            name +
            ", Path " +
            (choice.dsp + 1) +
            (choice.enabled === false ? " (this block is off: switch it on to hear it)" : ""),
    };
  }

  private itemView(item: ToneItem): {
    name?: string;
    iconUrls: string[];
    state?: string;
    sub: string;
    tag: string;
    tagClass: string;
  } {
    let sub: string;
    let tag = "";
    let tagClass = "";
    if (item.state === "getting") {
      sub = "downloading and fitting it to the Floor";
      tag = "Getting ready";
      tagClass = "wait";
    } else if (item.state === "failed") {
      sub = "did not get ready";
      tag = item.text || "Something went wrong. Pick it again on the site.";
      tagClass = "bad";
    } else if (item.state === "floor") {
      sub = "in your library";
      tag = "✓ Slot " + String(item.slot) + " · in the Captures drawer";
      tagClass = "ok";
    } else {
      sub = item.kept ? "in your library" : "heard, not kept";
    }
    if (item.gear) {
      const library = this.deps.server.library as (LibraryState & { gears?: Record<string, string> }) | null;
      const gearName = library && library.gears && library.gears[item.gear] ? library.gears[item.gear] : item.gear;
      sub = String(gearName) + " · " + sub;
    }
    return {
      name: item.name,
      iconUrls: this.deps.blockFacts.captureUrls({ icon: item.icon }),
      state: item.state,
      sub,
      tag,
      tagClass,
    };
  }

  private emptyText(t: ToneTray, aim: Block | null): string {
    return (
      "Pick a tone on the site. It shows here while it gets ready; then you can load it on the Floor. " +
      (t.ask || t.none
        ? ""
        : aim && !t.bound
          ? "It plays on " + this.deps.blockFacts.title(aim) + ", Path " + (aim.dsp + 1) + "."
          : t.bound === false
            ? "Select a NAM block in the chain first: the preview plays on it."
            : "")
    );
  }
}

function same(
  a: { dsp?: number; id?: string } | null | undefined,
  b: { dsp?: number; id?: string } | null | undefined,
): boolean {
  return !!a && !!b && a.dsp === b.dsp && a.id === b.id;
}

export type { ToneItem, ToneChoice };
