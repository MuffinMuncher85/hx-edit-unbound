// The library window's saved filters, layout and sort (nam_library.Library's view state).

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  KEPT_VIEW_KEYS,
  applySavedView,
  defaultViewState,
  updateViewState,
  type LibraryViewState,
} from "../../domain/backend/library";
import type { UnknownRecord } from "../../domain/backend/catalog/catalogRecord";

export class LibraryViewStore {
  readonly viewFile: string;
  private readonly folder: string;
  private view: LibraryViewState;
  private readonly listeners = new Set<() => void>();

  constructor(folder: string) {
    this.folder = folder;
    this.viewFile = join(folder, "library-view.json");
    this.view = this.load();
  }

  state(): LibraryViewState {
    return { ...this.view };
  }

  subscribe(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  private load(): LibraryViewState {
    try {
      return applySavedView(JSON.parse(readFileSync(this.viewFile, "utf8")));
    } catch {
      return defaultViewState();
    }
  }

  private save(): void {
    try {
      mkdirSync(this.folder, { recursive: true });
      const kept: UnknownRecord = {};
      for (const key of KEPT_VIEW_KEYS) kept[key] = this.view[key];
      const temporary = join(this.folder, `library-view.${process.pid}.tmp`);
      writeFileSync(temporary, `${JSON.stringify(kept)}\n`, "utf8");
      renameSync(temporary, this.viewFile);
    } catch {
      // A failed write only costs the filters next launch.
    }
  }

  update(value: unknown, identities: ReadonlySet<string> | Readonly<UnknownRecord>): boolean {
    const result = updateViewState(this.view, value, identities);
    if (!result) return false;
    if (!result.changed) return true;
    this.view = result.view;
    if (result.keptChanged) this.save();
    for (const callback of [...this.listeners]) {
      try {
        callback();
      } catch {
        // A closed presentation must not undo a successful view change.
      }
    }
    return true;
  }
}
