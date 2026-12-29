// HX Edit's value formatting and scaling rules, as pure functions.
//
// The rules come from the model catalog's HelixControls.json. Nothing here reads a page-wide
// `window.catalog` or `window.slotLabel`: callers pass the catalog, the parameter, its value and
// (when the page knows it) the IR slot label.

export interface FormatRange {
  lowerBound: number;
  upperBound: number;
  format?: string;
  formatUnits?: string;
  unitsMultiplier?: number;
  [key: string]: unknown;
}

export interface FormatRule {
  isDiscrete?: boolean;
  format?: string | string[] | FormatRange[];
  formatUnits?: string;
  minimumValue?: number;
  maximumValue?: number;
  dspToDisplayScale?: number;
  unitsMultiplier?: number;
  [key: string]: unknown;
}

export interface FormatCatalog {
  controls?: Record<string, FormatRule>;
  [key: string]: unknown;
}

export interface FormatParameter {
  id?: string;
  display?: string;
  min?: number;
  max?: number;
  kind?: string;
  whole?: boolean;
  [key: string]: unknown;
}

/** Implements the `printf` helper in the format module. */
export function printf(format: unknown, x: number): string {
  return String(format).replace(
    /%(\+?)(?:\.(\d+))?([fd%])/g,
    (_match, plus: string, digits: string | undefined, type: string) => {
      if (type === "%") return "%";
      let text = type === "d" ? String(Math.round(x)) : x.toFixed(digits ? +digits : 0);
      if (parseFloat(text) === 0) text = text.replace("-", "");
      return plus && parseFloat(text) >= 0 ? "+" + text : text;
    },
  );
}

/** Implements the `positions` helper in the format module. */
export function positions(catalog: FormatCatalog | null | undefined, p: FormatParameter): string[] | null {
  const rules = catalog?.controls?.[p.display ?? ""] || {};
  return rules.isDiscrete && Array.isArray(rules.format) ? (rules.format as string[]) : null;
}

/** Implements the `shown` helper in the format module. */
export function shown(
  catalog: FormatCatalog | null | undefined,
  p: FormatParameter,
  v: unknown,
  slotLabel?: (value: number) => string,
): string {
  const rules = catalog?.controls?.[p.display ?? ""] || {};
  if (v === undefined || v === null) return "";
  if (p.id === "Index" && typeof slotLabel === "function") {
    const label = slotLabel(Number(v));
    if (label) return label;
  }
  const names = positions(catalog, p);
  if (typeof v === "boolean") return String((names && names.length === 2 ? names : ["Off", "On"])[v ? 1 : 0]);
  if (names) return String(names[Math.round(Number(v)) - (typeof p.min === "number" ? p.min : 0)] ?? String(v));
  const value = Number(v);
  const min = typeof p.min === "number" ? p.min : 0;
  const max = typeof p.max === "number" ? p.max : 0;
  const d =
    rules.minimumValue !== undefined && rules.minimumValue !== null
      ? rules.minimumValue + ((value - min) / (max - min)) * ((rules.maximumValue as number) - rules.minimumValue)
      : value * (rules.dspToDisplayScale || 1);
  let format: string = rules.formatUnits || (typeof rules.format === "string" ? rules.format : "") || "%.1f";
  let scale = 1;
  if (Array.isArray(rules.format)) {
    const ranges = rules.format as FormatRange[];
    const range = ranges.find((entry) => d >= entry.lowerBound && d < entry.upperBound) || ranges[ranges.length - 1];
    format = range?.formatUnits || range?.format || "%.1f";
    scale = range?.unitsMultiplier || 1;
  }
  return printf(format, d * scale);
}

// times and frequencies turn evenly by ratio
export const wide = (p: FormatParameter): boolean =>
  typeof p.min === "number" && p.min > 0 && typeof p.max === "number" && p.max / p.min >= 50;

// 0..1 position of the control
export function turn(p: FormatParameter, v: unknown): number {
  const value = Number(v);
  if (typeof v !== "number" || !(typeof p.max === "number" && typeof p.min === "number" && p.max > p.min)) return 0;
  const t =
    wide(p) && value > 0
      ? Math.log(value / (p.min as number)) / Math.log((p.max as number) / (p.min as number))
      : (value - (p.min as number)) / ((p.max as number) - (p.min as number));
  return Math.min(1, Math.max(0, t));
}

/** Implements the `clamp` helper in the format module. */
export const clamp = (x: number): number => Math.min(1, Math.max(0, x));

// The control's own value at a position 0..1 of its travel, whatever its tempo switch says: the
// inverse of turn().
export function ownValueAt(p: FormatParameter, x: number): number {
  const position = clamp(x);
  if (p.kind === "steps" || p.whole === true) {
    return (p.min as number) + Math.round(position * ((p.max as number) - (p.min as number)));
  }
  return wide(p)
    ? (p.min as number) * Math.pow((p.max as number) / (p.min as number), position)
    : (p.min as number) + position * ((p.max as number) - (p.min as number));
}
