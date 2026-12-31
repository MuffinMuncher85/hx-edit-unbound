// The training tools' readiness on this PC (nam_tools.view): the helper scripts beside the converter, the
// training Python (HX_EDIT_NAM_TRAIN_PYTHON or the downloaded venv) and its requirements marker.

import { createHash } from "node:crypto";
import { readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

export interface NamToolsView {
  ready: boolean;
  scripts: boolean;
  python: "ready" | "update" | "missing";
  removable: boolean;
}

export interface NamToolsProbeOptions {
  converter?: string;
  requirementsPath?: string;
  env?: Record<string, string | undefined>;
  homeDir?: string;
  platform?: NodeJS.Platform;
}

const FIT_FILES = ["nam_refine.py", "nam_pedal.py", "nam2ir.py"] as const;
const MARKER = "hx-edit-unbound-tools.json";

/** Checks whether the value is a record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Checks whether the value is a file. */
function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Checks whether the value is a directory. */
function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Implements the `normalized` helper in the NAM tools probe module. */
function normalized(data: Buffer): Buffer {
  return Buffer.from(data.toString("latin1").replace(/\r\n/g, "\n"), "latin1");
}

export class NamToolsProbe {
  private readonly converter?: string;
  private readonly requirementsPath?: string;
  private readonly env: Record<string, string | undefined>;
  private readonly homeDir: string;
  private readonly platform: NodeJS.Platform;

  /** Initializes the NamToolsProbe instance and its dependencies. */
  constructor(options: NamToolsProbeOptions = {}) {
    this.converter = options.converter;
    this.requirementsPath = options.requirementsPath;
    this.env = options.env ?? {};
    this.homeDir = options.homeDir ?? homedir();
    this.platform = options.platform ?? process.platform;
  }

  /** Implements the `home` helper in the NAM tools probe module. */
  home(): string {
    const base = this.env["LOCALAPPDATA"] || join(this.homeDir, "AppData", "Local");
    return join(base, "HX Edit NAM");
  }

  /** Implements the `venv` helper in the NAM tools probe module. */
  venv(): string {
    return join(this.home(), "train-venv");
  }

  /** Implements the `venvPython` helper in the NAM tools probe module. */
  private venvPython(): string {
    return this.platform === "win32" ? join(this.venv(), "Scripts", "python.exe") : join(this.venv(), "bin", "python");
  }

  /** Implements the `ownPython` helper in the NAM tools probe module. */
  private ownPython(): string {
    const named = this.env["HX_EDIT_NAM_TRAIN_PYTHON"] || "";
    return named && isFile(named) ? named : "";
  }

  /** Implements the `scriptsReady` helper in the NAM tools probe module. */
  private scriptsReady(): boolean {
    if (!this.converter) return false;
    const tools = join(dirname(resolve(this.converter)), "helix-lt-nam-fit", "tools");
    return FIT_FILES.every((name) => isFile(join(tools, name)));
  }

  /** Implements the `requirementsHash` helper in the NAM tools probe module. */
  private requirementsHash(): string {
    if (!this.requirementsPath) return "";
    try {
      const data = normalized(readFileSync(this.requirementsPath));
      return createHash("sha256").update(data).digest("hex").slice(0, 16);
    } catch {
      return "";
    }
  }

  /** Returns the python state. */
  private pythonState(): NamToolsView["python"] {
    if (this.ownPython()) return "ready";
    let kept: unknown;
    try {
      kept = JSON.parse(readFileSync(join(this.venv(), MARKER), "utf8"));
    } catch {
      return "missing";
    }
    if (!isFile(this.venvPython())) return "missing";
    if (!isRecord(kept)) return "missing";
    return kept["requirements"] === this.requirementsHash() ? "ready" : "update";
  }

  /** Implements the `view` helper in the NAM tools probe module. */
  view(): NamToolsView {
    const scripts = this.scriptsReady();
    const python = this.pythonState();
    return {
      ready: scripts && python === "ready",
      scripts,
      python,
      removable: isDirectory(this.venv()) && !this.ownPython(),
    };
  }

  /** Implements the `remove` operation. */
  remove(): void {
    const target = this.venv();
    if (isDirectory(target)) rmSync(target, { recursive: true, force: true });
  }
}
