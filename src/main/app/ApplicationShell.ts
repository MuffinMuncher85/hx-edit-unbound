// Small desktop shell actions the Application menu calls; kept out of Application to keep its wiring compact.

import fs from 'node:fs';
import type { Shell } from 'electron';

import type { IPathResolver } from '../services/PathResolver';

export function openWebExternal(shell: Pick<Shell, 'openExternal'>, target: string): void {
  try {
    const url = new URL(target);
    if (url.protocol === 'https:' || url.protocol === 'http:') void shell.openExternal(url.href);
  } catch {
    // Not a web address.
  }
}

export function revealDataFolder(paths: IPathResolver, shell: Pick<Shell, 'openPath'>): void {
  const folder = paths.dataFolder();
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch {
    // Already there.
  }
  void shell.openPath(folder);
}
