// The Workbench page's asks: every command a renderer may send over the host bridge.

export const CLIENT_COMMAND_NAMES = [
  "add",
  "assign",
  "capture",
  "choose",
  "clear",
  "demoTone",
  "endpoint",
  "exit",
  "export",
  "floor",
  "ir",
  "layout",
  "levels",
  "library",
  "look",
  "lookSave",
  "menu",
  "menuBar",
  "model",
  "move",
  "moveSplit",
  "pin",
  "poll",
  "prefs",
  "preset",
  "redo",
  "reload",
  "remove",
  "rename",
  "route",
  "save",
  "scenePin",
  "select",
  "set",
  "setlist",
  "snapValue",
  "snapshot",
  "splitType",
  "tempo",
  "tone",
  "tool",
  "toolClose",
  "toolDock",
  "toolFront",
  "toolPlace",
  "tray",
  "undo",
] as const;

export type ClientCommandName = (typeof CLIENT_COMMAND_NAMES)[number];

/** A renderer ask; the value's shape depends on the named command. */
export type ClientCommand = {
  [Name in ClientCommandName]: { name: Name; value: unknown };
}[ClientCommandName];

/** Checks whether the value is a client command. */
export function isClientCommand(value: unknown): value is ClientCommand {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { name?: unknown };
  return typeof candidate.name === "string" && (CLIENT_COMMAND_NAMES as readonly string[]).includes(candidate.name);
}
