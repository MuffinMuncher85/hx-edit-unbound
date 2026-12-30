// Pointer, wheel and keyboard handling for a block parameter, plus the short-lived value that
// keeps a control from jumping back to HX Edit's last reading while a drag is in flight.

import { useEffect, useReducer, useRef } from "react";
import type { MutableRefObject } from "react";
import { clamp, ownValueAt as ownValueAtPure, positions, shown, turn } from "./format";
import type { FormatCatalog, FormatParameter } from "./format";

export interface ParamSync {
  switch: string;
  note: string;
  min: number;
  [key: string]: unknown;
}

export interface ParamShape extends FormatParameter {
  id: string;
  name?: string;
  kind?: string;
  default?: number | boolean;
  sync?: ParamSync;
}

export interface ParamState {
  values?: Record<string, unknown>;
}

export interface BlockRefLike {
  dsp: number;
  id: string;
}

export interface HeldValue {
  value: unknown;
  until: number;
}

export interface ParamToolsOptions {
  getCatalog: () => FormatCatalog | null | undefined;
  getState: () => ParamState | null | undefined;
  ask: (name: string, value?: unknown) => void;
  slotLabel?: (value: number) => string;
  held?: Map<string, HeldValue>;
}

interface Turning {
  key: string;
  min: number;
  max: number;
  whole: boolean;
}

export interface ParamTools {
  held: Map<string, HeldValue>;
  valueOf(key: string): unknown;
  setValue(block: BlockRefLike, key: string, value: unknown, phase?: string): void;
  synced(p: ParamShape): boolean;
  notes(): string[];
  positions(p: ParamShape): string[] | null;
  shown(p: ParamShape, value: unknown): string;
  turn(p: ParamShape, value: unknown): number;
  text(p: ParamShape): string;
  turning(p: ParamShape): Turning;
  position(p: ParamShape): number;
  ownValueAt(p: ParamShape, x: number): number;
  valueAt(p: ParamShape, x: number): number;
  wireControl(el: HTMLElement, p: ParamShape, block: BlockRefLike, redraw: () => void): void;
}

// A small stateful helper used both by the React controls and (during the migration) by the
// remaining page code. The held map belongs to the page, so every control sees the same values.
export function createParamTools({
  getCatalog,
  getState,
  ask,
  slotLabel,
  held = new Map(),
}: ParamToolsOptions): ParamTools {
  /** Implements the `catalog` helper in the use param drag module. */
  const catalog = (): FormatCatalog => getCatalog() || {};
  /** Implements the `state` helper in the use param drag module. */
  const state = (): ParamState => getState() || {};
  /** Implements the `valueOf` operation. */
  const valueOf = (key: string): unknown => {
    const mine = held.get(key);
    if (mine && (mine.until === 0 || Date.now() < mine.until)) return mine.value;
    return (state().values || {})[key];
  };
  /** Sets the value. */
  const setValue = (block: BlockRefLike, key: string, value: unknown, phase = "single"): void => {
    held.set(key, { value, until: phase === "begin" || phase === "move" ? 0 : Date.now() + 600 });
    ask("set", { dsp: block.dsp, id: block.id, key, value, phase });
  };
  /** Implements the `synced` helper in the use param drag module. */
  const synced = (p: ParamShape): boolean => !!(p.sync && valueOf(p.sync.switch) === true);
  /** Implements the `notes` helper in the use param drag module. */
  const notes = (): string[] => {
    const list = catalog().controls?.sync_note?.format;
    return Array.isArray(list) ? (list as string[]) : [];
  };
  /** Returns the shown value. */
  const shownValue = (p: ParamShape, value: unknown): string => shown(catalog(), p, value, slotLabel);
  /** Implements the `text` helper in the use param drag module. */
  const text = (p: ParamShape): string => {
    if (synced(p) && p.sync) {
      const note = valueOf(p.sync.note);
      return typeof note === "number" ? notes()[Math.round(note) - (p.sync.min || 0)] || "" : "";
    }
    return shownValue(p, valueOf(p.id));
  };
  /** Implements the `turning` helper in the use param drag module. */
  const turning = (p: ParamShape): Turning => {
    if (p.sync && synced(p))
      return { key: p.sync.note, min: p.sync.min, max: p.sync.min + notes().length - 1, whole: true };
    return { key: p.id, min: p.min ?? 0, max: p.max ?? 0, whole: p.kind === "steps" || p.whole === true };
  };
  /** Implements the `position` helper in the use param drag module. */
  const position = (p: ParamShape): number => {
    const t = turning(p);
    const v = valueOf(t.key);
    if (typeof v !== "number") return 0;
    return t.whole ? clamp((v - t.min) / Math.max(1, t.max - t.min)) : turn(p, v);
  };
  /** Implements the `ownValueAt` helper in the use param drag module. */
  const ownValueAt = (p: ParamShape, x: number): number => ownValueAtPure(p, x);
  /** Implements the `valueAt` helper in the use param drag module. */
  const valueAt = (p: ParamShape, x: number): number => {
    if (!synced(p)) return ownValueAt(p, x);
    const t = turning(p);
    return t.min + Math.round(clamp(x) * (t.max - t.min));
  };

  /** Implements the `wireControl` helper in the use param drag module. */
  const wireControl = (el: HTMLElement, p: ParamShape, block: BlockRefLike, redraw: () => void): void => {
    // A control changes the block as HX Edit's sliders do: the '.lever' (a switch) flips with a
    // click, the '.dial' turns with a vertical drag, the wheel or the arrow keys, and goes back
    // to its default with a double-click; a '.sync' button makes a time follow the tempo.
    // A '.track' (the Workbench's Classic+ sliders) is the same control laid flat.
    const lever = el.querySelector<HTMLElement>(".lever");
    const dial = el.querySelector<HTMLElement>(".dial, .track");
    const sync = el.querySelector<HTMLElement>(".sync");
    const across = !!dial && dial.classList.contains("track");
    /** Implements the `along` helper in the use param drag module. */
    const along = (e: PointerEvent): number => {
      if (!dial) return 0;
      const r = dial.getBoundingClientRect();
      return (e.clientX - r.left) / Math.max(1, r.width);
    };
    if (sync)
      sync.onclick = () => {
        if (p.sync) setValue(block, p.sync.switch, !synced(p), "single");
        redraw();
      };
    if (lever) {
      lever.onclick = () => {
        const now = valueOf(p.id);
        const max = typeof p.max === "number" ? p.max : 0;
        setValue(block, p.id, typeof now === "number" ? (now === max ? (p.min ?? 0) : max) : now !== true, "single");
        redraw();
      };
      return;
    }
    if (!dial) return;
    let from: { y: number; x: number; moved: boolean } | null = null;
    let blurWindow: Window | null = null;
    let last: unknown = null;
    let waiting = false;
    let nudging: ReturnType<typeof setTimeout> | null = null;
    /** Implements the `push` helper in the use param drag module. */
    const push = (value: unknown, phase: string): void => {
      last = value;
      setValue(block, turning(p).key, value, phase);
      redraw();
    };
    // A press alone changes nothing (and a double-click is two of them): the drag begins with its first change.
    dial.onpointerdown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      try {
        dial.setPointerCapture(e.pointerId);
      } catch {
        /* a pointer that is already gone */
      }
      blurWindow = el.ownerDocument.defaultView;
      blurWindow?.addEventListener("blur", release);
      from = { y: e.clientY, x: position(p), moved: false };
      last = valueAt(p, from.x);
      el.classList.add("live");
      if (across) dial.onpointermove?.(e); // (a press on the track goes there: a change of its own)
    };
    dial.onpointermove = (e: PointerEvent) => {
      if (!from) return;
      const value = valueAt(p, across ? along(e) : from.x + (from.y - e.clientY) / (e.shiftKey ? 900 : 190));
      if (value === last) return;
      if (!from.moved) {
        from.moved = true;
        setValue(block, turning(p).key, last, "begin");
      }
      last = value;
      held.set(turning(p).key, { value, until: 0 });
      redraw();
      if (waiting) return; // one message a frame is plenty
      waiting = true;
      requestAnimationFrame(() => {
        waiting = false;
        if (from) setValue(block, turning(p).key, last, "move");
      });
    };
    /** Implements the `release` helper in the use param drag module. */
    const release = (): void => {
      blurWindow?.removeEventListener("blur", release);
      blurWindow = null;
      if (!from) return;
      const moved = from.moved;
      from = null;
      el.classList.remove("live");
      if (moved) push(last, "end");
    };
    dial.onpointerup = release;
    dial.onpointercancel = release;
    dial.onlostpointercapture = release;
    // The wheel and the arrow keys: a run of small steps is one drag for HX Edit's undo.
    const nudge = (direction: number, fine: boolean): void => {
      const t = turning(p);
      const step = t.whole ? 1 / Math.max(1, t.max - t.min) : fine ? 0.002 : 0.01;
      const value = valueAt(p, position(p) + direction * step);
      if (nudging === null) push(valueAt(p, position(p)), "begin");
      else clearTimeout(nudging);
      push(value, "move");
      nudging = setTimeout(() => {
        nudging = null;
        push(last, "end");
      }, 350);
    };
    // (not a slider's track: in a list of them the wheel scrolls the list, a change by a passing wheel would be unasked)
    if (!across)
      dial.onwheel = (e: WheelEvent) => {
        e.preventDefault();
        if (!from) nudge(e.deltaY < 0 ? 1 : -1, e.shiftKey);
      };
    dial.onkeydown = (e: KeyboardEvent) => {
      if (["ArrowUp", "ArrowRight"].includes(e.key)) nudge(1, e.shiftKey);
      else if (["ArrowDown", "ArrowLeft"].includes(e.key)) nudge(-1, e.shiftKey);
      else return;
      e.preventDefault();
    };
    dial.ondblclick = () => {
      if (!synced(p) && typeof p.default === "number") push(p.default, "single");
    };
  };

  return {
    held,
    valueOf,
    setValue,
    synced,
    notes,
    /** Implements the `positions` helper in the use param drag module. */
    positions: (p: ParamShape) => positions(catalog(), p),
    shown: shownValue,
    /** Implements the `turn` helper in the use param drag module. */
    turn: (p: ParamShape, value: unknown) => turn(p, value),
    text,
    turning,
    position,
    ownValueAt,
    valueAt,
    wireControl,
  };
}

export interface UseParamDragOptions {
  catalog: FormatCatalog | null | undefined;
  state: ParamState | null | undefined;
  ask: (name: string, value?: unknown) => void;
  param: ParamShape | null | undefined;
  block: BlockRefLike | null | undefined;
  slotLabel?: (value: number) => string;
  valueOfValue?: unknown;
}

export interface ParamDrag {
  ref: MutableRefObject<HTMLDivElement | null>;
  valueOf(key: string): unknown;
  value: unknown;
  text: string;
  position: number;
  synced: boolean;
  notes: string[];
  tools: ParamTools;
  redraw: () => void;
}

// React hook used by ParamControl. The hook owns the held map and reattaches the same pointer /
// wheel / key behaviour to the rendered element. Display values are derived on each React render.
export function useParamDrag({
  catalog,
  state,
  ask,
  param,
  block,
  slotLabel,
  valueOfValue,
}: UseParamDragOptions): ParamDrag {
  const held = useRef<Map<string, HeldValue> | null>(null);
  if (!held.current) held.current = new Map();
  const elRef = useRef<HTMLDivElement | null>(null);
  const latest = useRef<UseParamDragOptions>({ catalog, state, ask, param, block, slotLabel });
  latest.current = { catalog, state, ask, param, block, slotLabel };
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  const toolsRef = useRef<ParamTools | null>(null);
  if (!toolsRef.current) {
    toolsRef.current = createParamTools({
      /** Returns the catalog. */
      getCatalog: () => latest.current.catalog,
      /** Returns the state. */
      getState: () => latest.current.state,
      /** Implements the `ask` helper in the use param drag module. */
      ask: (name, value) => latest.current.ask(name, value),
      /** Implements the `slotLabel` helper in the use param drag module. */
      slotLabel: (value) => latest.current.slotLabel?.(value) ?? "",
      held: held.current,
    });
  }
  const tools = toolsRef.current;
  const blockKey = block ? `${block.dsp}|${block.id}` : "";
  useEffect(() => {
    held.current?.clear();
    redraw();
  }, [blockKey]);
  useEffect(() => {
    const el = elRef.current;
    if (!el || !param || !block) return undefined;
    tools.wireControl(el, param, block, redraw);
    return () => {
      for (const node of el.querySelectorAll<HTMLElement>(".lever, .dial, .track, .sync")) {
        node.onclick = node.onpointerdown = node.onpointermove = node.onpointerup = node.onpointercancel = null;
        node.onwheel = node.onkeydown = node.ondblclick = null;
      }
    };
  }, [param && param.id, blockKey, param && param.sync && param.sync.switch, tools]);
  return {
    ref: elRef,
    /** Implements the `valueOf` operation. */
    valueOf: (key) => tools.valueOf(key),
    value: valueOfValue !== undefined ? valueOfValue : param ? tools.valueOf(param.id) : undefined,
    text: param ? tools.text(param) : "",
    position: param ? tools.position(param) : 0,
    synced: param ? tools.synced(param) : false,
    notes: tools.notes(),
    tools,
    redraw,
  };
}
