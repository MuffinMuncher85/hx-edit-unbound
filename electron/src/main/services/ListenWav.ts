// RIFF/WAVE header inspection and NAM's standard v3 input lookup for the A/B Hear source.

import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";

const NAM_NAMES = ["nam_v3_input.wav", "v3_0_0.wav", "input.wav"];
const NAM_LENGTH = { min: 189, max: 191 };
const RATE = 48000;

interface WavHead {
  rate: number;
  frames: number;
}

/** Parses the wav head. */
function parseWavHead(head: Buffer, size: number): WavHead | null {
  if (head.length < 12 || head.toString("ascii", 0, 4) !== "RIFF" || head.toString("ascii", 8, 12) !== "WAVE")
    return null;
  let format: { rate: number; block: number } | null = null;
  let frames: number | null = null;
  let position = 12;
  while (position + 8 <= head.length && position < size) {
    const tag = head.toString("ascii", position, position + 4);
    const declared = head.readUInt32LE(position + 4);
    const body = position + 8;
    if (tag === "fmt " && body + 16 <= head.length) {
      format = { rate: head.readUInt32LE(body + 4), block: head.readUInt16LE(body + 12) };
    }
    if (tag === "data") {
      const available = Math.max(0, size - body);
      frames = format && format.block > 0 ? Math.floor(Math.min(declared, available) / format.block) : 0;
    }
    if (tag === "data") break;
    position = body + declared + (declared & 1);
  }
  if (!format || frames === null || !format.rate) return null;
  return { rate: format.rate, frames };
}

/** Implements the `wavHead` helper in the listen wav module. */
export function wavHead(path: string): WavHead | null {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return null;
  }
  try {
    const size = fstatSync(fd).size;
    const head = Buffer.alloc(Math.min(size, 65536));
    readSync(fd, head, 0, head.length, 0);
    return parseWavHead(head, size);
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Checks whether the value is a NAM input. */
function isNamInput(path: string): boolean {
  const head = wavHead(path);
  if (!head || head.rate !== RATE) return false;
  const seconds = head.frames / head.rate;
  return seconds >= NAM_LENGTH.min && seconds <= NAM_LENGTH.max;
}

/** Implements the `namInput` helper in the listen wav module. */
export function namInput(folder: string, home: string, extra: string[]): string | null {
  const folders = [folder, join(home, "Downloads"), join(home, "Documents")];
  const candidates = [...extra, ...folders.flatMap((folderPath) => NAM_NAMES.map((name) => join(folderPath, name)))];
  return candidates.find((candidate) => isNamInput(candidate)) ?? null;
}
