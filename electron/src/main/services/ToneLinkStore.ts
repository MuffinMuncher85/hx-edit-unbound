// Persistent TONE3000 model-link memory (tone3000.py's tone-links.json).

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { isRecord, type UnknownRecord } from "../../domain/backend/catalog/catalogRecord";
import { rememberToneLink, toneLinkForProfile } from "../../domain/backend/tone3000";

/** Removes the temporary. */
function removeTemporary(path: string | null): void {
  if (!path) return;
  try {
    unlinkSync(path);
  } catch {
    // The successful rename already moved it; a failed write may leave it behind.
  }
}

export class ToneLinkStore {
  readonly filePath: string;

  /** Initializes the ToneLinkStore instance and its dependencies. */
  constructor(filePath: string) {
    this.filePath = filePath;
  }

  /** Implements the `read` operation. */
  private read(): UnknownRecord | null {
    if (!existsSync(this.filePath)) return {};
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.filePath, "utf8"));
      return isRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  /** tone3000.tone_link: the remembered tone page for a profile ending in a model ID. */
  toneLink(profile: string | null | undefined): string | null {
    if (!/ \d+$/.test(profile ?? "")) return null;
    const links = this.read();
    return links ? toneLinkForProfile(profile, links) : null;
  }

  /** tone3000.remember_link: remember a model's tone page; false when the record cannot be updated. */
  remember(modelId: unknown, url: string): boolean {
    const links = this.read();
    if (!links) return false;
    let update: ReturnType<typeof rememberToneLink>;
    try {
      update = rememberToneLink(links, modelId, url);
    } catch {
      return false;
    }
    if (!update.changed) return true;
    let temporary: string | null = null;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      temporary = join(dirname(this.filePath), `.${randomUUID()}.tmp`);
      writeFileSync(temporary, `${JSON.stringify(update.links, null, 2)}\n`, "utf8");
      renameSync(temporary, this.filePath);
      return true;
    } catch {
      return false;
    } finally {
      removeTemporary(temporary);
    }
  }
}
