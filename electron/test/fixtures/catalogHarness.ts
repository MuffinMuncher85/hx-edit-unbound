// Disposable per-user roots, platform-shaped path helpers and scripted native-dialog responses for catalog tests.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { DialogLike } from "../../src/main/app/DialogLike";

/** Create a disposable user-data root and track it for cleanup. */
export function disposableRoot(roots: string[], prefix = "hx-catalog-test-"): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  roots.push(root);
  return root;
}

/** Remove every tracked temp root. */
export function cleanupRoots(roots: string[]): void {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
}

/** A path with the separators a platform would use, including spaces and a non-ASCII folder name. */
export function platformPath(platform: NodeJS.Platform, ...parts: string[]): string {
  const separator = platform === "win32" ? "\\" : "/";
  return parts.join(separator);
}

/** Minimal scripted DialogLike: every message response and open-dialog answer is consumed in order. */
export class FakeDialog implements DialogLike {
  messages: Array<Parameters<DialogLike["showMessageBox"]>[0]> = [];
  opens: Array<Parameters<DialogLike["showOpenDialog"]>[0]> = [];
  messageResponses: number[] = [];
  openResponses: Array<{ canceled: boolean; filePaths: string[] }> = [];

  /** Record a message box and return the next scripted response. */
  async showMessageBox(options: Parameters<DialogLike["showMessageBox"]>[0]): Promise<{ response: number }> {
    this.messages.push(options);
    return { response: this.messageResponses.shift() ?? 0 };
  }

  /** Record an open dialog and return the next scripted selection. */
  async showOpenDialog(
    options: Parameters<DialogLike["showOpenDialog"]>[0],
  ): Promise<{ canceled: boolean; filePaths: string[] }> {
    this.opens.push(options);
    return this.openResponses.shift() ?? { canceled: true, filePaths: [] };
  }
}
