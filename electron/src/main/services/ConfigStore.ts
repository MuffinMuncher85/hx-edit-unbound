// The app's own desktop.json settings, read defensively and written atomically.

import fs from "node:fs";
import path from "node:path";

import type { ILogger } from "./DesktopLogger";

export interface IConfigStore {
  load(): Record<string, unknown>;
  save(value: Record<string, unknown>): void;
}

export interface ConfigStoreOptions {
  file: string;
  logger?: Pick<ILogger, "log">;
}

export class ConfigStore implements IConfigStore {
  private readonly file: string;
  private readonly logger?: Pick<ILogger, "log">;

  /** Initializes the ConfigStore instance and its dependencies. */
  constructor({ file, logger }: ConfigStoreOptions) {
    this.file = file;
    this.logger = logger;
  }

  /** Implements the `load` operation. */
  load(): Record<string, unknown> {
    try {
      const value: unknown = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  /** Implements the `save` operation. */
  save(value: Record<string, unknown>): void {
    let temporary: string | null = null;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      temporary = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(value, null, 2));
      fs.renameSync(temporary, this.file);
      temporary = null;
    } catch (error) {
      this.logger?.log(`could not save ${this.file}: ${(error as Error).message}`);
      this.removeTemporary(temporary);
    }
  }

  /** Removes the temporary. */
  private removeTemporary(temporary: string | null): void {
    if (!temporary) return;
    try {
      fs.unlinkSync(temporary);
    } catch {
      // The temporary file was never created.
    }
  }
}
