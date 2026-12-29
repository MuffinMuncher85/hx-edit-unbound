// The Floor connection sheet: firmware wording and the last reading's result.

import { when } from "./words";
import type { FirmwareInfo, FloorState, SheetView } from "./types";

export const VIA: Record<string, string> = { identify: " its identify query", emmc: " through its memory" };
/** Implements the `firmwareWords` helper in the connection module. */
export function firmwareWords(fw: FirmwareInfo | null | undefined): string {
  // what the last reading said of the firmware (artPacks null: the Floor tools here are too old to say)
  if (!fw) return "Not read yet.";
  if (fw.artPacks === false)
    return "Without Art packs. Build a new HX Unbound firmware with the firmware builder and flash it as before.";
  if (fw.artPacks !== true)
    return "Can’t tell: the Floor tools here are older than Art packs. Update the hx-unbound-floor submodule.";
  return (
    "HX Unbound" +
    (fw.version ? " release " + fw.version : "") +
    ", with Art packs" +
    (fw.names ? " · built with " + (fw.names === "real" ? "real" : "Helix") + " names" : "") +
    "."
  );
}

/** Returns the sheet view. */
export function sheetView(s: FloorState): SheetView {
  const c = s.connection || {},
    last = c.last;
  const why: Record<string, string> = {
    "not-connected": "the Floor wasn’t connected",
    unsupported: "its firmware doesn’t support Art packs",
    busy: "HX Edit had the link",
    error: "the Floor didn’t answer",
  };
  /** Implements the `whenLast` helper in the connection module. */
  function whenLast(): string {
    if (!last) return "None yet.";
    const read = when(last.at);
    return (
      read.charAt(0).toUpperCase() +
      read.slice(1) +
      (last.why
        ? " · " + (why[last.why] || "it failed") + "."
        : " · the Floor answered" + (VIA[last.via || ""] || "") + ".")
    );
  }
  return {
    title: "Floor connection",
    items: [
      ["Floor tools", c.tools ? "Found." : "Not found. Update the hx-unbound-floor submodule or reinstall this build."],
      ["USB packages", c.usb ? "Found." : "Missing. Run npm run setup."],
      ["Line 6 HX Edit 3.82", c.hx_edit ? "Found." : "Not found. Install it from Line 6."],
      [
        "Firmware’s .live.json",
        c.live
          ? "Found."
          : "Not found. It’s the small “.live.json” file the firmware builder gave you with your firmware (its “Developer file (.live.json)”). Only sending needs it, not reading; Update your Floor asks for it.",
      ],
      ["Floor firmware", firmwareWords(c.firmware)],
      ["Last reading", whenLast()],
    ],
  };
}
