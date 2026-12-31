// Static layout view assets: icons, mode copy and the layout thumbnails.

export const ICON = {
  swap: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13"/></svg>',
  power:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v6"/><path d="M4.5 4.2a5 5 0 1 0 7 0"/></svg>',
  undo: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 3 2.5 6l3 3"/><path d="M2.5 6h7a4 4 0 0 1 0 8H7"/></svg>',
  trash:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 9h6.6l.7-9M6.7 7v4.5M9.3 7v4.5"/></svg>',
  search:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>',
  split:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8h4l4-4h4M6 8l4 4h4"/></svg>',
  mix: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 8h-4L6 4H2M10 8l-4 4H2"/></svg>',
  jack: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16h8"/><rect x="12" y="12" width="10" height="8" rx="2"/><path d="M22 14.5h4.5M22 17.5h4.5"/><path d="M4 16c0-6 4-9 9-9"/></svg>',
  expand:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"/></svg>',
  shrink:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13 7H9V3M9 7l4.5-4.5M3 9h4v4M7 9l-4.5 4.5"/></svg>',
  x: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  back: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3.5 5 8l4.5 4.5"/></svg>',
};

export const RAIL_ICON: Record<string, string> = {
  capture:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="10" cy="10" r="3"/></svg>',
  cloud:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M6 15.5a3.5 3.5 0 0 1-.4-7A4.5 4.5 0 0 1 14.3 8a3.7 3.7 0 0 1-.3 7.5z"/></svg>',
  ir: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 10h3l1.5-5 3 11 2.5-8 1.5 4H18"/></svg>',
  floor:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2" y="6" width="16" height="9" rx="1.5"/><circle cx="6" cy="12" r="1"/><circle cx="10" cy="12" r="1"/><circle cx="14" cy="12" r="1"/><path d="M5 8.5h6"/></svg>',
  level:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 16V9M10 16V4M15 16v-5"/></svg>',
  library:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 4.5h4v11H3zM8 4.5h4v11H8z"/><path d="M13 5.2l3.7-1 2.6 10.6-3.7 1z"/></svg>',
  presets:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3.5 5h13M3.5 10h13M3.5 15h8"/></svg>',
};

export const IR_BLOCK = "HD2_ImpulseResponse1024";
export const IR_TINT = [242, 48, 145];
export const STAGE_BIG = new Set(["amp", "preamp", "cab"]);
export const STAGE_BIG_GEAR = new Set(["amp", "preamp", "amp-cab", "amp-pedal-cab", "cab"]);
export const LEVELS_WHAT = "Evens out the volume of your presets and snapshots, so they are all as loud as each other.";
export const TOOL_WAIT_MS = 6000;
export const LAYOUT_NAMES: Record<string, string> = {
  workbench: "Workbench",
  classicplus: "Classic+",
  stage: "Rig on stage",
  classic: "Classic",
};

/** Implements the `layoutThumb` helper in the layout view assets module. */
export function layoutThumb(kind: string): string {
  /** Implements the `r` helper in the layout view assets module. */
  const r = (x: number, y: number, w: number, h: number, f: string, o = 1): string =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="${f}" opacity="${o}"/>`;
  /** Implements the `dots` helper in the layout view assets module. */
  const dots = (y: number, n: number, x0: number, gap: number, f: string): string =>
    Array.from(
      { length: n },
      (_, i) => `<rect x="${x0 + gap * i}" y="${y}" width="7" height="7" rx="1.5" fill="${f}"/>`,
    ).join("");
  /** Implements the `rings` helper in the layout view assets module. */
  const rings = (n: number, x0: number, y: number, f: string, rr: number): string =>
    Array.from(
      { length: n },
      (_, i) => `<circle cx="${x0 + 10 * i}" cy="${y}" r="${rr}" fill="none" stroke="${f}" stroke-width="1.2"/>`,
    ).join("");
  const bodies: Record<string, string> = {
    workbench:
      r(0, 0, 96, 8, "#1c1f26") +
      r(0, 8, 9, 50, "#15171c") +
      dots(14, 7, 14, 11, "#b070e0") +
      dots(25, 5, 14, 11, "#5a606c") +
      r(12, 36, 22, 20, "#1c1f26") +
      rings(5, 44, 47, "#b070e0", 3.2),
    classicplus:
      r(0, 0, 96, 8, "#1c1f26") +
      r(2, 10, 26, 46, "#1c1f26") +
      Array.from({ length: 7 }, (_, i) => r(4, 14 + 5.6 * i, 22, 2.4, "#5a606c")).join("") +
      dots(13, 6, 32, 10.5, "#b070e0") +
      dots(22, 5, 32, 10.5, "#5a606c") +
      r(30, 33, 14, 23, "#1c1f26") +
      r(46, 33, 16, 23, "#1c1f26") +
      Array.from({ length: 5 }, (_, i) => r(66, 36 + 4.2 * i, 26, 1.8, "#b070e0", 0.9 - i * 0.12)).join(""),
    stage:
      '<defs><linearGradient id="skyth" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#2a0f4a"/><stop offset=".55" stop-color="#ff5a36"/><stop offset=".56" stop-color="#1a0a16"/><stop offset="1" stop-color="#050506"/></linearGradient></defs>' +
      r(0, 0, 96, 58, "url(#skyth)") +
      '<circle cx="48" cy="30" r="11" fill="#ffd21e" opacity=".9"/>' +
      r(0, 32, 96, 26, "#0a0508", 0.78) +
      dots(26, 6, 14, 12, "#eceef2") +
      r(4, 44, 88, 11, "#15171c", 0.92) +
      rings(5, 34, 49.5, "#ff8a5c", 2.6),
    classic:
      r(0, 0, 96, 6, "#e9e9e9") +
      r(0, 6, 96, 52, "#2b2b2b") +
      r(2, 9, 24, 47, "#3a3a3a") +
      Array.from({ length: 7 }, (_, i) => r(4, 13 + 5.6 * i, 20, 2.4, "#8a8a8a")).join("") +
      dots(12, 6, 31, 10.5, "#c9c9c9") +
      dots(21, 5, 31, 10.5, "#8a8a8a") +
      r(29, 32, 14, 24, "#3a3a3a") +
      r(45, 32, 16, 24, "#3a3a3a") +
      Array.from({ length: 5 }, (_, i) => r(65, 35 + 4.2 * i, 27, 1.8, "#d0d0d0", 0.9)).join(""),
  };
  return `<svg class="th" viewBox="0 0 96 58" aria-hidden="true">${bodies[kind] || ""}</svg>`;
}
