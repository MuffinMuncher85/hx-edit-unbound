// The live session's settings.json: the same file the Focus look, Floor look and gear choice use.

import { ConfigStore } from "./ConfigStore";

export class LiveSettingsStore {
  private readonly store: ConfigStore;

  constructor(file: string) {
    this.store = new ConfigStore({ file });
  }

  load(): Record<string, unknown> {
    return this.store.load();
  }

  save(settings: Record<string, unknown>): void {
    this.store.save(settings);
  }
}
