// The desktop app's log goes to its data folder first and is then mirrored to the terminal. The terminal's stdout
// can be a pipe that has already closed, so mirroring is best effort: it must never throw an uncaught EPIPE or stop
// later file logging.

import fs from "node:fs";
import path from "node:path";

export interface ILogger {
  log(line: string): string;
}

export interface LogStream {
  write(text: string, callback?: (error?: Error | null) => void): unknown;
  on(event: "error", listener: () => void): unknown;
  destroyed?: boolean;
  writableEnded?: boolean;
}

export interface DesktopLoggerOptions {
  file: string;
  stream?: LogStream;
  now?: () => Date;
}

export class DesktopLogger implements ILogger {
  private readonly file: string;
  private readonly now: () => Date;
  private readonly stream: LogStream | undefined;
  private mirror: boolean;

  /** Initializes the DesktopLogger instance and its dependencies. */
  constructor({ file, stream = process.stdout, now = () => new Date() }: DesktopLoggerOptions) {
    this.file = file;
    this.now = now;
    this.stream = stream;
    this.mirror = !!stream && typeof stream.write === "function" && !stream.destroyed && !stream.writableEnded;
    if (stream && typeof stream.on === "function")
      stream.on("error", () => {
        this.stopMirror();
      });
  }

  /** Implements the `log` helper in the desktop logger module. */
  log(line: string): string {
    const text = `[${this.now().toISOString()}] ${line}`;
    this.writeFile(text);
    this.writeMirror(text);
    return text;
  }

  /** Writes the file. */
  private writeFile(text: string): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, `${text}\n`);
    } catch {
      // Logging must never stop the app, even when the data folder is not writable.
    }
  }

  /** Writes the mirror. */
  private writeMirror(text: string): void {
    if (!this.mirror || !this.stream) return;
    try {
      this.stream.write(`${text}\n`, (error?: Error | null) => {
        if (error) this.stopMirror();
      });
    } catch {
      this.stopMirror();
    }
  }

  /** Stops the mirror. */
  private stopMirror(): void {
    this.mirror = false;
  }
}

/** Compatibility factory: returns the log function, as the earlier module-level service did. */
export function createDesktopLog(options: DesktopLoggerOptions): (line: string) => string {
  const logger = new DesktopLogger(options);
  return (line) => logger.log(line);
}
