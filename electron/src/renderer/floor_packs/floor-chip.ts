// The compact Floor chip component: draws the chipView model and forwards its asks.

import { make } from "./dom";
import { chipView } from "./chip-view";
import type { ChipLocal, FloorChipApi, FloorChipOptions, FloorSend, MadeElement } from "./types";

/** Implements the `FloorChip` helper in the floor chip module. */
export function FloorChip(send: FloorSend, options?: FloorChipOptions): FloorChipApi {
  const opts = options || {};
  const el = make("span", "fchip");
  const local: ChipLocal = { applyAsk: false };
  /** Implements the `draw` helper in the floor chip module. */
  function draw(): void {
    const v = chipView(api.state, local);
    el.hidden = !v;
    if (!v) {
      el.replaceChildren();
      el.className = "fchip";
      return;
    }
    el.className = "fchip " + v.tone + ((v.actions || []).length ? "" : " plain");
    const words = make("span");
    if (v.lead) words.append(make("b", "", v.lead));
    if (v.rest) words.append(make("span", "", v.rest));
    const kids: MadeElement[] = [make("i"), words];
    for (const a of v.actions || []) {
      const b = make("button", a.link ? "fchip-link" : a.ghost ? "ap-ghost" : "", a.label);
      b.disabled = !!a.disabled;
      b.onclick = () => {
        if (a.do === "applyAsk") {
          local.applyAsk = true;
          draw();
          return;
        }
        if (a.do === "cancel") {
          local.applyAsk = false;
          draw();
          return;
        }
        if (a.do === "packs") {
          if (opts.openPacks) opts.openPacks();
          return;
        }
        if (a.do === "apply") {
          local.applyAsk = false;
          draw();
          send(a.do, { discard: true });
          return;
        }
        send(a.do);
      };
      kids.push(b);
    }
    el.replaceChildren(...kids);
  }
  const api: FloorChipApi = {
    el,
    state: null,
    /** Implements the `set` operation. */
    set: (state) => {
      api.state = state || null;
      const key = state && state.chip ? state.chip.key : undefined;
      local.applyAsk = local.applyAsk && ["look", "linking"].includes(key || "");
      draw();
    },
  };
  draw();
  return api;
}
