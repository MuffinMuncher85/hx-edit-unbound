// Small DOM helpers shared by the Art packs tab and the Floor chip.

import type { MadeElement } from "./types";

const doc: Document | null = typeof document !== "undefined" ? document : null;

/** Implements the `make` operation. */
export function make(tag: string, cls?: string, text?: string | null): MadeElement {
  if (!doc) throw new Error("No document to build the Floor look with");
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}
/** Implements the `status` helper in the dom module. */
export function status(
  tone: string | null | undefined,
  text: string | undefined,
  small?: string | null,
  warn?: string | null,
): MadeElement {
  const st = make("span", "ap-st " + (tone || "none"));
  st.append(make("span", "", text));
  if (small || warn) {
    const words = make("small", "", small || "");
    if (warn) words.append(make("span", "ap-warn", warn));
    st.append(words);
  }
  return st;
}
