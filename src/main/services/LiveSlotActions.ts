// The Library page's slot and capture actions: load/use/pick/end/replace, versions, clearing and the library
// actions the page sends through the 'levels' and 'library' asks.

import type { ServerMessage } from "../../shared/protocol/messages";
import { isRecord } from "../../domain/backend/catalog/catalogRecord";
import { sessionMessage } from "../../domain/backend/session/messages";
import type { LiveSlotService } from "./LiveSlotService";
import { loadAction, loadManyAction, pickAction, replaceAction, useAction } from "./LiveSlotCaptureActions";
import {
  floorRemoveAction,
  storeRemoveAction,
  useVersionAction,
  versionDefaultAction,
  versionRemoveAction,
} from "./LiveSlotVersionActions";

export { clearAction } from "./LiveSlotClearActions";

const OPTIMIZE_ACTIONS: ReadonlySet<string> = new Set([
  "optimize",
  "optimizeCancel",
  "light",
  "lightCancel",
  "listen",
  "listenStop",
  "toolsDownload",
  "toolsCancel",
  "toolsRemove",
  "toolsDismiss",
]);

/** Implements the `levelsAction` helper in the live slot actions module. */
export async function levelsAction(slots: LiveSlotService, value: unknown): Promise<ServerMessage[]> {
  if (!isRecord(value)) return slots.notice("Invalid library action.");
  const doing = typeof value.do === "string" ? value.do : "";
  if (doing.startsWith("level")) return slots.levels.handle(doing, value.arg);
  return dispatchSlotAction(slots, doing, value);
}

/** Implements the `dispatchSlotAction` helper in the live slot actions module. */
function dispatchSlotAction(
  slots: LiveSlotService,
  doing: string,
  value: Record<string, unknown>,
): ServerMessage[] | Promise<ServerMessage[]> {
  const page = pageSlotAction(slots, doing, value);
  if (page) return page;
  const capture = captureSlotAction(slots, doing, value);
  if (capture) return capture;
  if (!OPTIMIZE_ACTIONS.has(doing)) return slots.notice("That library action is not available.");
  return optimizeAction(slots, value);
}

/** Implements the `pageSlotAction` helper in the live slot actions module. */
function pageSlotAction(slots: LiveSlotService, doing: string, value: Record<string, unknown>): ServerMessage[] | null {
  switch (doing) {
    case "open":
      return openPage(slots, value);
    case "close":
      return closePage(slots);
    case "end":
      return endAction(slots);
    default:
      return null;
  }
}

/** Implements the `captureSlotAction` helper in the live slot actions module. */
function captureSlotAction(
  slots: LiveSlotService,
  doing: string,
  value: Record<string, unknown>,
): ServerMessage[] | Promise<ServerMessage[]> | null {
  const arg = value.arg;
  const key = value.key;
  switch (doing) {
    case "load":
      return loadAction(slots, arg);
    case "loadMany":
      return loadManyAction(slots, arg);
    case "use":
      return useAction(slots, arg);
    case "pick":
      return pickAction(slots, arg);
    case "replace":
      return replaceAction(slots, arg);
    case "versionDefault":
      return versionDefaultAction(slots, arg, key);
    case "versionRemove":
      return versionRemoveAction(slots, arg, key);
    case "useVersion":
      return useVersionAction(slots, arg, key);
    case "floorRemove":
      return floorRemoveAction(slots, arg, key);
    case "storeRemove":
      return storeRemoveAction(slots, value);
    default:
      return null;
  }
}

/** Implements the `optimizeAction` helper in the live slot actions module. */
async function optimizeAction(slots: LiveSlotService, value: unknown): Promise<ServerMessage[]> {
  const messages = await slots.optimize.handle(value);
  return [...messages, ...slots.sessionStatus()];
}

/** Implements the `libraryAction` helper in the live slot actions module. */
export function libraryAction(slots: LiveSlotService, value: unknown): ServerMessage[] | Promise<ServerMessage[]> {
  if (isRecord(value) && (value.do === "versionDefault" || value.do === "versionRemove")) {
    return levelsAction(slots, value);
  }
  return slots.library.handleLocal("library", value);
}

/** Opens the page. */
function openPage(slots: LiveSlotService, value: Record<string, unknown>): ServerMessage[] {
  slots.page = typeof value.page === "string" ? value.page : "";
  if (slots.page !== "library") return slots.sessionStatus();
  if (!slots.synced) {
    slots.sync();
    slots.applyState();
  }
  return [...slots.stateMessage(), ...slots.sessionStatus(), ...slots.libraryMessages()];
}

/** Closes the page. */
function closePage(slots: LiveSlotService): ServerMessage[] {
  slots.page = "";
  const messages = slots.endPreview();
  return [...messages, ...slots.stateMessage(), sessionMessage("closed", {})];
}

/** Implements the `endAction` helper in the live slot actions module. */
function endAction(slots: LiveSlotService): ServerMessage[] {
  return [...slots.endPreview(), ...slots.stateMessage(), ...slots.sessionStatus()];
}
