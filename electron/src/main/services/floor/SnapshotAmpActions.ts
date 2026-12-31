// Live action for a snapshot-amp plan. It returns one typed result beside the ordinary state message; refusals stay
// notices and produce no chain write.

import type { LiveHost } from "../../../domain/backend/live/liveTypes";
import type { ServerMessage } from "../../../shared/protocol/messages";
import { SnapshotAmpService, parseSnapshotAmpRequest } from "./SnapshotAmpService";

/** Runs one snapshot-amp request and surfaces its result without pretending a multi-step job is one undo. */
export function snapshotAmpAction(host: LiveHost, value: unknown): ServerMessage[] {
  const request = parseSnapshotAmpRequest(value);
  if (!request) return host.notice("That snapshot amp request could not be read.");
  const block = host.state.blocks.find((item) => item.dsp === request.dsp && item.id === request.id) ?? null;
  if (!block) return host.notice("That amp block is not in the unit’s preset.");
  const messages: ServerMessage[] = [];
  const service = new SnapshotAmpService(undefined, (message) => messages.push(message));
  const result = service.execute(host, request);
  const detail = result.outcomes.find((item) => item.detail)?.detail;
  return [
    ...host.messages(),
    ...messages,
    ...(result.outcomes.some((item) => item.state === "confirmed")
      ? []
      : host.notice(detail ?? "No snapshot amp changed.")),
  ];
}
