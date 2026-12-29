// The Art packs tab component: draws the packsView model and handles its local confirmations.

import { make, status } from "./dom";
import { packsView } from "./packs-view";
import type {
  ActionModel,
  ArtLocal,
  ArtPacksApi,
  ArtPacksOptions,
  FloorSend,
  MadeElement,
  PacksView,
  ViewRow,
} from "./types";

/** Implements the `ArtPacks` helper in the art packs module. */
export function ArtPacks(send: FloorSend, options?: ArtPacksOptions): ArtPacksApi {
  const opts = options || {};
  const el = make("div", "apk");
  const local: ArtLocal = { confirm: false, applyAsk: false, sheet: false, changed: false, choice: null };
  /** Implements the `btn` helper in the art packs module. */
  function btn(a: ActionModel | undefined, primary?: boolean): MadeElement {
    if (!a) throw new TypeError("Missing Art packs action");
    const cls = opts.button
      ? opts.button + (primary ? " pri" : "")
      : "ap-btn" + (primary ? " ap-pri" : "") + (a.ghost || primary === false ? " ap-ghost" : "");
    const b = make("button", cls, a.label);
    if (opts.button && primary) b.style.setProperty("--c", "176 112 224");
    b.disabled = !!a.disabled;
    b.onclick = () => act(a);
    return b;
  }
  /** Implements the `act` helper in the art packs module. */
  function act(a: ActionModel): void {
    if (a.do === "confirm") {
      local.confirm = true;
      local.applyAsk = false;
      draw();
      return;
    }
    if (a.do === "applyAsk") {
      local.applyAsk = true;
      local.confirm = false;
      draw();
      return;
    }
    if (a.do === "cancel") {
      local.confirm = local.applyAsk = false;
      draw();
      return;
    }
    if (a.do === "apply") {
      local.applyAsk = false;
      draw();
      send("apply", { discard: true });
      return;
    }
    if (a.do === "sheet") {
      local.sheet = !local.sheet;
      draw();
      return;
    }
    if (a.do === "send") {
      local.confirm = false;
      draw();
      send("send", { discard: true });
      return;
    }
    if (a.do === "use") {
      local.changed = true;
      local.choice = a.choice;
      draw();
      send("use", { choice: a.choice });
      return;
    }
    if (a.do === "artGet") {
      send("artGet", { variant: a.variant });
      return;
    }
    if (a.do === "check") {
      send("check", { discard: true });
      return;
    }
    send(a.do);
  }
  /** Returns the card view. */
  function cardView(v: PacksView): MadeElement {
    // the one sentence and its one button
    const card = make("div", "ap-card" + (v.card.calm ? " calm" : ""));
    card.append(make("h3", "", v.card.title));
    if (v.card.line) card.append(make("p", "", v.card.line));
    if (v.card.line2) card.append(make("p", "", v.card.line2));
    const restart = v.card.restart;
    if (restart) {
      const note = make("div", "ap-note ap-restart", restart.text),
        done = make("button", "ap-link", restart.link.label);
      done.onclick = () => act(restart.link);
      note.append(done);
      card.append(note);
    }
    if (v.card.note) card.append(make("div", "ap-note", v.card.note));
    const primary = v.card.primary,
      quiet = v.card.quiet;
    if (primary || quiet) card.append(actionsBox(v, primary, quiet));
    return card;
  }
  /** Implements the `actionsBox` helper in the art packs module. */
  function actionsBox(v: PacksView, primary: ActionModel | undefined, quiet: ActionModel | undefined): MadeElement {
    const box = make("div", "ap-act");
    if (v.card.confirm) {
      const row = make("div", "ap-pair");
      row.append(btn(quiet, false), btn(primary, true));
      box.append(row);
      return box;
    }
    if (primary) box.append(btn(primary, true));
    if (primary && primary.sub) box.append(make("small", "", primary.sub));
    if (quiet) box.append(btn({ ghost: true, ...quiet }, false));
    return box;
  }
  /** Returns the choice view. */
  function choiceView(v: PacksView): MadeElement {
    // Show gear as
    const choice = make("div", "ap-choice"),
      seg = make("div", "ap-seg");
    seg.setAttribute("role", "radiogroup");
    for (const o of v.choice.options) {
      const b = make("button", o.on ? "on" : "", o.label);
      b.setAttribute("aria-checked", String(o.on));
      b.setAttribute("role", "radio");
      b.onclick = () => {
        if (!o.on) act({ do: "use", choice: o.id });
      };
      seg.append(b);
    }
    choice.append(make("span", "", "Show gear as"), seg, make("span", "ap-hint", v.choice.hint));
    return choice;
  }
  /** Implements the `noteLine` helper in the art packs module. */
  function noteLine(r: ViewRow): MadeElement {
    const quietLine = make("small", "ap-quiet", r.floor.note);
    const link = r.floor.link;
    if (!link) return quietLine;
    const linkButton = make("button", "ap-link", link.label);
    linkButton.disabled = !!link.disabled;
    linkButton.onclick = () => act(link);
    quietLine.append(linkButton);
    return quietLine;
  }
  /** Implements the `packRow` helper in the art packs module. */
  function packRow(r: ViewRow): MadeElement {
    const row = make("div", "ap-row"),
      pack = make("div", "ap-pack"),
      th = make("span", "ap-th " + r.thumb),
      words = make("span");
    if (r.thumb !== "ap-scn") th.append(make("i"), make("i"), make("i"));
    words.append(make("b", "", r.title));
    if (r.tag) words.append(make("span", "ap-tag", r.tag));
    words.append(make("small", "", r.blurb));
    pack.append(th, words);
    const pc = make("div"),
      fl = make("div");
    pc.append(make("span", "ap-cell-head", "On this PC"), status(r.pc.tone, r.pc.text, r.pc.small));
    const bar = r.pc.bar;
    if (bar !== undefined) {
      const barEl = make("span", "ap-bar"),
        fill = make("i");
      fill.style.setProperty("width", Math.round(100 * bar) + "%");
      barEl.append(fill);
      pc.append(barEl);
    }
    const pcAction = r.pc.action;
    if (pcAction) {
      pc.append(make("span", "ap-sp"));
      pc.append(btn({ ...pcAction }, pcAction.ghost ? false : undefined));
    }
    const st = status(r.floor.tone, r.floor.text, r.floor.small, r.floor.warn);
    if (r.floor.note) st.append(noteLine(r)); // a quiet line: what happens by itself, and "or now"
    fl.append(make("span", "ap-cell-head", "On your Floor"), st);
    const floorAction = r.floor.action;
    if (floorAction) {
      fl.append(make("span", "ap-sp"));
      fl.append(btn({ ...floorAction }, floorAction.ghost ? false : undefined));
    }
    row.append(pack, pc, fl);
    return row;
  }
  /** Returns the rows view. */
  function rowsView(v: PacksView): MadeElement {
    // every pack, on this PC and on the Floor
    const table = make("div", "ap-table"),
      head = make("div", "ap-row head");
    const fh = make("div", "", "On your Floor");
    if (v.floorHead) fh.append(make("small", "", v.floorHead));
    head.append(make("div", "", "Pack"), make("div", "", "On this PC"), fh);
    table.append(head);
    let group: string | null = null;
    for (const r of v.rows) {
      if (r.group && r.group !== group) {
        group = r.group;
        table.append(make("div", "ap-grp", group));
      }
      table.append(packRow(r));
    }
    return table;
  }
  /** Returns the foot view. */
  function footView(v: PacksView): MadeElement {
    // the foot: where packs come from; reading the Floor again; what the connection needs
    const foot = make("div", "ap-foot"),
      check = make("button", "ap-link", v.check.label),
      conn = make("button", "ap-link", "Floor connection…");
    check.disabled = v.check.disabled;
    check.onclick = () => act(v.check);
    conn.onclick = () => act({ do: "sheet" });
    foot.append(make("span", "", v.foot), make("span", "ap-sp"), check, conn);
    return foot;
  }
  /** Returns the sheet view. */
  function sheetView(v: PacksView): MadeElement | null {
    const sheetView = v.sheet;
    if (!sheetView) return null;
    const sheet = make("div", "ap-sheet"),
      h = make("h4", "", sheetView.title),
      dl = make("dl"),
      close = make("button", "ap-link", "Close");
    close.onclick = () => act({ do: "sheet" });
    h.append(make("span", "ap-sp"), close);
    for (const [k, w] of sheetView.items) dl.append(make("dt", "", k), make("dd", "", w));
    sheet.append(h, dl);
    return sheet;
  }
  /** Implements the `draw` helper in the art packs module. */
  function draw(): void {
    const v = packsView(api.state || null, local);
    const parts: MadeElement[] = [];
    parts.push(cardView(v), choiceView(v));
    if (v.rows.length) parts.push(rowsView(v));
    parts.push(footView(v));
    const sheet = sheetView(v);
    if (sheet) parts.push(sheet);
    el.replaceChildren(...parts);
  }
  const api: ArtPacksApi = {
    el,
    state: null,
    /** Implements the `set` operation. */
    set: (state) => {
      if (state && api.state && state.choice !== api.state.choice) local.changed = true;
      if (state && state.choice === local.choice) local.choice = null;
      api.state = state || null;
      draw();
    },
    /** Implements the `refresh` helper in the art packs module. */
    refresh: () => send("refresh"),
  };
  draw();
  send("refresh");
  return api;
}
