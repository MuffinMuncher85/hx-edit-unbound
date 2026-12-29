// The live session's settings.json: the same file the Focus look, Floor look and gear choice use.

import { ConfigStore } from "./ConfigStore";

export class LiveSettingsStore {
  private readonly store: ConfigStore;

  /** Initializes the LiveSettingsStore instance and its dependencies. */
  constructor(file: string) {
    this.store = new ConfigStore({ file });
  }

  /** Implements the `load` operation. */
  load(): Record<string, unknown> {
    return this.store.load();
  }

  /** Implements the `save` operation. */
  save(settings: Record<string, unknown>): void {
    this.store.save(settings);
  }
}
