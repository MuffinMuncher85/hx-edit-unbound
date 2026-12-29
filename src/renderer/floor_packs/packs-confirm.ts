// The two local confirmation cards for Send to Floor and Apply now.

import type { ArtLocal, CardModel } from "./types";

/** Implements the `confirmationCard` helper in the packs confirm module. */
export function confirmationCard(local: ArtLocal, what: string, minutes: number | undefined): CardModel | null {
  if (local.applyAsk) {
    return {
      title: "Apply now?",
      confirm: true,
      line: "HX Edit closes for a few seconds while your Floor takes the look, then opens again by itself.",
      line2: "Save your preset first.",
      primary: { do: "apply", label: "Close HX Edit and apply" },
      quiet: { do: "cancel", label: "Not now" },
    };
  }
  if (!local.confirm) return null;
  return {
    title: "Update your Floor?",
    confirm: true,
    line:
      what +
      " go to the Floor. It takes " +
      (minutes ? "about " + minutes + " minutes" : "a while") +
      ", because the Floor’s USB link is slow. Until it finishes, the Floor shows no gear pictures. When it’s done, turn your Floor off and on to see them.",
    line2: "HX Edit has to close while it runs, and opens again by itself. Save your preset first.",
    primary: { do: "send", label: "Close HX Edit and send" },
    quiet: { do: "cancel", label: "Not now" },
  };
}
