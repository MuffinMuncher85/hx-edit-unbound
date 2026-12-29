// Shared NAM library vocabulary from nam_library.py and nam_convert.py.

export const IR_NAME_LIMIT = 31;
export const MAX_NAM_FILE = 64 * 1024 * 1024;
export const MAX_PICTURE = 256;
export const PICTURE_FILE_LIMIT = 512 * 1024;
export const SOUNDS_SAME_ERROR = 0.03;

export const GEARS = {
  amp: "Amp",
  "amp-cab": "Amp + cab",
  pedal: "Pedal",
  preamp: "Preamp",
  cab: "Cab capture",
  studio: "Studio",
  outboard: "Outboard",
  experimental: "Experimental",
  space: "Space",
  "pedal-amp": "Pedal + amp",
  "amp-pedal-cab": "Pedal + amp + cab",
  "": "Unsorted",
} as const;

export type GearName = keyof typeof GEARS;

export const INSTRUMENTS = {
  guitar: "Guitar",
  bass: "Bass",
  any: "Both",
} as const;

export type InstrumentName = keyof typeof INSTRUMENTS;

export const VERSION_KEYS = ["pedal", "light16", "light14"] as const;
export type VersionKey = (typeof VERSION_KEYS)[number];

export interface VersionInfo {
  readonly label: string;
  readonly extension: ".wav" | ".nam";
  readonly block: string;
}

export const VERSIONS: Readonly<Record<VersionKey, VersionInfo>> = {
  pedal: { label: "Pedal", extension: ".wav", block: "NAM Pedal" },
  light16: { label: "Light", extension: ".nam", block: "NAM Lite 16" },
  light14: { label: "Lighter", extension: ".nam", block: "NAM Lite 14" },
};

export const VERSION_TAGS: Readonly<Record<VersionKey, string>> = {
  pedal: " PED",
  light16: " L16",
  light14: " L14",
};

// Amps, cabs and amp rigs are split by instrument; pedals and the rest suit either.
export const AMP_GEARS: ReadonlySet<string> = new Set([
  "amp",
  "amp-cab",
  "preamp",
  "cab",
  "pedal-amp",
  "amp-pedal-cab",
  "",
]);

// Whole words only, so a Fender Bassman or Bassbreaker stays a guitar amp.
export const BASS_NAME = /(?<![a-z0-9])(bass|svt|darkglass|aguilar|markbass|gallien[- ]?krueger|b7k)(?![a-z0-9])/i;

export const IDENTITY_PATTERN = /^[0-9a-f]{64}$/;
export const UPLOADED_PATTERN = /^u_[0-9a-f]{16}$/;
export const VERSION_PAYLOAD_PATTERN = /^[0-9a-f]{64}$/;

/** Checks whether the value is a gear name. */
export function isGearName(value: unknown): value is GearName {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(GEARS, value);
}

/** Checks whether the value is a instrument name. */
export function isInstrumentName(value: unknown): value is InstrumentName {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(INSTRUMENTS, value);
}

/** Checks whether the value is a version key. */
export function isVersionKey(value: unknown): value is VersionKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(VERSIONS, value);
}
