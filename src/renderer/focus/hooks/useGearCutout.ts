// React hook that loads and computes transparent gear cutout images for the Focus stage.

import { useEffect, useState } from "react";
import type { MutableRefObject } from "react";

export interface GearCutout {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

// A picture's own pixels give its outline: crop to the transparent border so the gear can stand
// on the scene's floor. One promise per URL; errors resolve to null, like a missing picture.
const cuts = new Map<string, Promise<GearCutout | null>>();

/** Implements the `scanBox` helper in the use gear cutout module. */
function scanBox(data: Uint8ClampedArray, w: number, h: number): [number, number, number, number] {
  let l = w;
  let t = h;
  let r = -1;
  let b = -1;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! <= 12) continue;
    const pixel = (i - 3) / 4;
    const x = pixel % w;
    const y = (pixel - x) / w;
    if (x < l) l = x;
    if (x > r) r = x;
    if (y < t) t = y;
    if (y > b) b = y;
  }
  return r >= l && b >= t ? [l, t, r - l + 1, b - t + 1] : [0, 0, w, h];
}

/** Implements the `outlineBox` helper in the use gear cutout module. */
function outlineBox(pen: CanvasRenderingContext2D, w: number, h: number): [number, number, number, number] {
  try {
    return scanBox(pen.getImageData(0, 0, w, h).data, w, h);
  } catch {
    // A picture the page may not read is shown whole.
    return [0, 0, w, h];
  }
}

/** Implements the `picture` helper in the use gear cutout module. */
export function picture(url: string): Promise<GearCutout | null> {
  let found = cuts.get(url);
  if (!found) {
    found = new Promise<GearCutout | null>((resolve) => {
      const img = new Image();
      // Electron serves these files same-origin under hxapp://app/. Setting crossOrigin makes Chromium
      // ask for a CORS response, which this custom protocol does not give, and the picture fails.
      img.onload = () => {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const pen = canvas.getContext("2d", { willReadFrequently: true });
        if (!pen) {
          resolve(null);
          return;
        }
        pen.drawImage(img, 0, 0);
        const box = outlineBox(pen, w, h);
        const out = document.createElement("canvas");
        out.width = box[2];
        out.height = box[3];
        out.getContext("2d")?.drawImage(canvas, box[0], box[1], box[2], box[3], 0, 0, box[2], box[3]);
        resolve({ canvas: out, w: box[2], h: box[3] });
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
    cuts.set(url, found);
  }
  return found;
}

/** Implements the `firstPicture` helper in the use gear cutout module. */
export async function firstPicture(urls: string[] | null | undefined): Promise<GearCutout | null> {
  for (const url of urls || []) {
    const found = await picture(url);
    if (found) return found;
  }
  return null;
}

/** Implements the `paint` helper in the use gear cutout module. */
export function paint(target: HTMLCanvasElement | null | undefined, source: GearCutout | null): void {
  if (!target) return;
  target.width = source ? source.w : 1;
  target.height = source ? source.h : 1;
  if (source) target.getContext("2d")?.drawImage(source.canvas, 0, 0);
}

// Draw the first picture that loads into each supplied canvas. `urls` is the block's full
// fallback list (given, capture, model); it changes when another block is picked.
export function useGearCutout(
  urls: string[] | null | undefined,
  targets: Array<MutableRefObject<HTMLCanvasElement | null> | null | undefined>,
): { key: string; drawn: number; found: boolean | null } {
  const key = (urls || []).join("|");
  const [drawn, setDrawn] = useState(0);
  const [found, setFound] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void firstPicture(urls).then((source) => {
      if (!live) return;
      for (const target of targets) paint(target && target.current, source);
      setFound(!!source);
      setDrawn((value) => value + 1);
    });
    return () => {
      live = false;
    };
    // The URL list is the stable key; targets are refs with stable identity.
  }, [key]);
  return { key, drawn, found };
}
