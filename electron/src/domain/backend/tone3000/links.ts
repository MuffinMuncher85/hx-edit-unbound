// TONE3000 model-link memory: model ID -> tone page, from tone3000.py's tone_link/remember_link.

import type { UnknownRecord } from "../catalog/catalogRecord";
import { integerValue, isTone3000HttpsUrl, linksRecord } from "./urls";

/** tone3000.tone_link: the remembered tone page for a profile name ending in a model ID. */
export function toneLinkForProfile(profile: string | null | undefined, links: unknown): string | null {
  const match = / (\d+)$/.exec(profile ?? "");
  if (!match) return null;
  const url = linksRecord(links)[match[1] ?? ""];
  return isTone3000HttpsUrl(url) ? url : null;
}

export interface ToneLinkUpdate {
  links: UnknownRecord;
  changed: boolean;
}

/** tone3000.remember_link: add a model's tone page, leaving an already-equal record alone. */
export function rememberToneLink(links: unknown, modelId: unknown, url: string): ToneLinkUpdate {
  const record = linksRecord(links);
  const key = String(integerValue(modelId));
  if (record[key] === url) return { links: record, changed: false };
  return { links: { ...record, [key]: url }, changed: true };
}
