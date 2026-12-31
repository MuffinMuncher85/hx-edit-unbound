// Per-file desktop-drop observations: a new batch gets provisional rows, and only its own terminal message
// may settle each file. The renderer never sees file bytes or a desktop path.

import type { ServerMessage } from "../../shared/protocol/messages";
import type { TransferOutcome } from "../../shared/types/floorCapture";
import type { DropTransferRow } from "./store/overlaySlice";
import type { WorkbenchStoreApi } from "./store/types";
import { captureTransferView } from "./services/CaptureTransferModels";

let dropSequence = 0;

/** Creates one provisional row per offered desktop file and publishes the batch. */
export function beginDropBatch(
  store: WorkbenchStoreApi,
  drawer: "captures" | "irs",
  files: readonly { name?: string }[],
): DropTransferRow[] {
  const stamp = Date.now();
  const rows: DropTransferRow[] = files.map((file, index) => ({
    id: `drop-${stamp}-${dropSequence++}-${index}`,
    drawer,
    name: file.name || "Dropped file",
    state: "queued",
    label: "Queued",
    detail: "Waiting for the desktop file and Floor result.",
  }));
  store.getState().setDropTransfers(rows);
  return rows;
}

/** Applies one typed capture outcome to the matching non-terminal row in the latest drop batch. */
function observeCaptureTransfer(
  store: WorkbenchStoreApi,
  outcome: TransferOutcome,
  name?: string,
  drawer?: "captures" | "irs",
): void {
  if (!name || !drawer) return;
  const row = store
    .getState()
    .dropTransfers.find((item) => item.name === name && item.drawer === drawer && isPending(item.state));
  if (!row) return;
  const view = captureTransferView(outcome);
  store.getState().updateDropTransfer(row.id, {
    state: outcome.state,
    label: view.label,
    detail: view.detail,
  });
}

/** Consumes returned messages so every dropped file gets a pending or terminal visible row. */
export function settleDropMessages(store: WorkbenchStoreApi, messages: readonly ServerMessage[]): void {
  for (const message of messages) {
    if (message.type === "captureTransfer")
      observeCaptureTransfer(store, message.outcome, message.name, message.drawer);
  }
  const notices = messages.filter((message) => message.type === "notice");
  for (const row of store.getState().dropTransfers.filter((item) => isPending(item.state))) {
    const text = notices
      .filter((notice) => notice.type === "notice" && notice.text.includes(row.name))
      .map((notice) => (notice.type === "notice" ? notice.text : ""))
      .join(" ");
    if (!text) continue;
    const state = noticeState(text);
    store.getState().updateDropTransfer(row.id, {
      state,
      label: noticeLabel(state),
      detail: text,
    });
  }
}

/** Marks a non-terminal row whose call failed without any returned message. */
export function failPendingDrops(store: WorkbenchStoreApi, drawer: "captures" | "irs", reason: string): void {
  for (const row of store.getState().dropTransfers.filter((item) => item.drawer === drawer && isPending(item.state)))
    store.getState().updateDropTransfer(row.id, { state: "failed", label: "Failed", detail: reason });
}

/** Reports whether an outcome has not yet settled. */
function isPending(state: DropTransferRow["state"]): boolean {
  return state === "queued" || state === "preparing" || state === "writing" || state === "verifying";
}

/** Infers the only trustworthy row state available from the pre-existing IR notice path. */
function noticeState(text: string): DropTransferRow["state"] {
  if (/unresolved|read the Floor again/i.test(text)) return "unknown";
  if (/is now in|is already in/i.test(text)) return /already/i.test(text) ? "unchanged" : "confirmed";
  return "refused";
}

/** Gives a notice-derived outcome the same short label vocabulary as typed outcomes. */
function noticeLabel(state: DropTransferRow["state"]): string {
  if (state === "confirmed") return "Confirmed on the Floor";
  if (state === "unchanged") return "Already on the Floor";
  if (state === "unknown") return "Unresolved; read the Floor again";
  return "Refused";
}
