// Pure Workbench layout rules: panel sizes, open-panel state, layout switches and side-list placement.

export interface WorkbenchViewState {
  drawer: string;
  half: string;
  full: string;
}

export type WorkbenchViewInput = Partial<WorkbenchViewState> | null | undefined;

export const WORKBENCH_SIZES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  presets: ["drawer", "full"],
  captures: ["drawer"],
  irs: ["drawer"],
  look: ["half", "full"],
  level: ["half", "full"],
  library: ["full"],
  tone: ["full"],
});

export const WORKBENCH_LAYOUTS: Readonly<Record<string, { built: boolean }>> = Object.freeze({
  workbench: { built: true },
  classicplus: { built: true },
  stage: { built: true },
});

/** Implements the `workbenchLayoutOf` helper in the layout module. */
export function workbenchLayoutOf(name: unknown): string {
  return typeof name === "string" &&
    Object.prototype.hasOwnProperty.call(WORKBENCH_LAYOUTS, name) &&
    WORKBENCH_LAYOUTS[name]?.built
    ? name
    : "workbench";
}

/** Implements the `workbenchSizes` helper in the layout module. */
export function workbenchSizes(layout: string): Readonly<Record<string, readonly string[]>> {
  return layout === "stage" ? { ...WORKBENCH_SIZES, look: ["full"], level: ["full"] } : WORKBENCH_SIZES;
}

/** Returns the workbench view. */
export function workbenchView(
  view: WorkbenchViewInput,
  action: string,
  name: string,
  layout: string,
): WorkbenchViewState {
  const v: WorkbenchViewState = { drawer: "", half: "", full: "", ...(view || {}) };
  const sizes = workbenchSizes(layout)[name] || [];
  const sidebar = layout === "classicplus";
  /** Opens the full. */
  const openFull = (): void => {
    v.full = name;
    if (v.half && v.half !== name) v.half = "";
  };
  /** Implements the `place` helper in the layout module. */
  const place = (size: "drawer" | "half", thing: string): void => {
    v[size] = thing;
    if (thing && !sidebar) v[size === "drawer" ? "half" : "drawer"] = "";
  };
  if (action === "rail" || action === "open") railAction(v, action, name, sizes, sidebar, openFull, place);
  else if (action === "expand") {
    if (sizes.includes("full")) openFull();
  } else if (action === "shrink") shrinkAction(v, layout, place);
  else if (action === "back") v.full = "";
  else if (action === "close") {
    closeAction(v, name, sidebar);
  } else if (action === "escape") {
    if (v.full) v.full = "";
    else v.half = "";
  } else if (action === "select") {
    if (v.half === "level") v.half = "";
  } else if (action === "goto") {
    v.full = "";
    v.half = "";
  }
  return v;
}

/** Closes the action. */
function closeAction(v: WorkbenchViewState, name: string, sidebar: boolean): void {
  for (const size of ["drawer", "half", "full"] as const) {
    if (v[size] === name && !(sidebar && size === "drawer")) v[size] = "";
  }
}

/** Implements the `railAction` helper in the layout module. */
function railAction(
  v: WorkbenchViewState,
  action: string,
  name: string,
  sizes: readonly string[],
  sidebar: boolean,
  openFull: () => void,
  place: (size: "drawer" | "half", thing: string) => void,
): void {
  const size = sizes[0];
  const toggle = action === "rail" && !(sidebar && size === "drawer");
  if (size === "drawer" || size === "half") {
    if (v.full) {
      v.full = "";
      place(size, name);
    } else {
      place(size, toggle && v[size] === name ? "" : name);
    }
  } else if (size === "full") {
    if (toggle && v.full === name) v.full = "";
    else openFull();
  }
}

/** Implements the `shrinkAction` helper in the layout module. */
function shrinkAction(
  v: WorkbenchViewState,
  layout: string,
  place: (size: "drawer" | "half", thing: string) => void,
): void {
  const was = v.full;
  const size = (workbenchSizes(layout)[was] || [])[0];
  v.full = "";
  if (size === "drawer" || size === "half") place(size, was);
}

/** Implements the `workbenchRailOn` helper in the layout module. */
export function workbenchRailOn(view: WorkbenchViewState | null | undefined, name: string, layout: string): boolean {
  if (!view) return false;
  if (layout === "classicplus" && (WORKBENCH_SIZES[name] || [])[0] === "drawer") return view.drawer === name;
  return view.full ? view.full === name : view.drawer === name || view.half === name;
}

export const WORKBENCH_SIDE_FIRST = "presets";

/** Implements the `workbenchSwitch` helper in the layout module. */
export function workbenchSwitch(view: WorkbenchViewInput, to: string): WorkbenchViewState {
  const v: WorkbenchViewState = { drawer: "", half: "", full: "", ...(view || {}) };
  const sizes = workbenchSizes(to);
  for (const size of ["drawer", "half", "full"] as const) {
    const value = v[size];
    if (!value) continue;
    const available = sizes[value] || [];
    if (available.includes(size)) continue;
    if (size !== "full" && available.includes("full") && !v.full) v.full = value;
    v[size] = "";
  }
  if (to === "classicplus" && !v.drawer) v.drawer = WORKBENCH_SIDE_FIRST;
  if (to === "workbench" && v.drawer && v.half) v.drawer = "";
  return v;
}

export interface WorkbenchPlaces {
  rail: "rail" | "side" | "glass";
  sidebar: boolean;
  drawer: string;
  half: string;
  full: string;
  chain: boolean;
}

/** Implements the `workbenchPlaces` helper in the layout module. */
export function workbenchPlaces(layout: string, view: WorkbenchViewInput): WorkbenchPlaces {
  const v: WorkbenchViewState = { drawer: "", half: "", full: "", ...(view || {}) };
  const plus = layout === "classicplus";
  const stage = layout === "stage";
  return {
    rail: plus ? "side" : stage ? "glass" : "rail",
    sidebar: plus,
    drawer: v.drawer && (plus || !v.full) ? v.drawer : "",
    half: !v.full && !stage ? v.half : "",
    full: v.full,
    chain: !v.full,
  };
}

/** Implements the `workbenchSwitchSide` helper in the layout module. */
export function workbenchSwitchSide(
  view: WorkbenchViewInput,
  from: string,
  to: string,
  auto: boolean,
): { view: WorkbenchViewState; auto: boolean } {
  let v: WorkbenchViewState = { drawer: "", half: "", full: "", ...(view || {}) };
  if (from === "classicplus" && to !== "classicplus" && auto && v.drawer === WORKBENCH_SIDE_FIRST)
    v = { ...v, drawer: "" };
  const had = v.drawer;
  const next = workbenchSwitch(v, to);
  const opened = to !== "classicplus" ? false : from === "classicplus" ? !!auto : !had && !!next.drawer;
  return { view: next, auto: opened };
}
