// Plays an A/B render on the PC's default output, never the Floor (nam_ab.Player). macOS uses afplay,
// Windows PowerShell's SoundPlayer after checking the default device, Linux aplay/paplay/ffplay.

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { statSync } from "node:fs";
import { delimiter, join } from "node:path";

export interface ListenPlayer {
  play(path: string): Promise<void>;
  stop(): void;
}

export interface DefaultListenPlayerOptions {
  platform?: NodeJS.Platform;
  outputName?: () => string | null;
  spawnProcess?: ListenSpawn;
}

export interface PlaybackCommand {
  file: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
}

export type ListenSpawn = (
  command: string,
  args: string[],
  options: { stdio: "ignore"; windowsHide: boolean; env?: NodeJS.ProcessEnv },
) => ChildProcess;

const FLOOR_WORDS = ["helix", "line 6"];
const UNAVAILABLE = "Playback on this PC is not available.";
const WINDOWS_PLAY = [
  "$p = [Environment]::GetEnvironmentVariable('HX_AB_LISTEN_WAV')",
  "$player = New-Object System.Media.SoundPlayer $p",
  "$player.PlaySync()",
].join("; ");

const WINDOWS_CAPS = `using System;
using System.Runtime.InteropServices;
public static class HxOut {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct Caps {
    public ushort wMid; public ushort wPid; public uint vDriverVersion;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string szPname;
    public uint dwFormats; public ushort wChannels; public ushort wReserved1; public uint dwSupport;
  }
  [DllImport("winmm.dll", EntryPoint="waveOutMessage")]
  public static extern uint Msg(IntPtr h, uint m, out uint p1, out uint p2);
  [DllImport("winmm.dll", CharSet=CharSet.Unicode, EntryPoint="waveOutGetDevCapsW")]
  public static extern uint CapsFn(UIntPtr device, out Caps caps, uint size);
  public static string Get() {
    uint device, flags;
    if (Msg(new IntPtr(-1), 0x2015, out device, out flags) != 0) return "";
    Caps caps;
    if (CapsFn(new UIntPtr(device), out caps, (uint)Marshal.SizeOf(typeof(Caps))) != 0) return "";
    return caps.szPname ?? "";
  }
}`;

const WINDOWS_OUTPUT_SCRIPT = [
  `Add-Type -TypeDefinition @'\n${WINDOWS_CAPS}\n'@ -Language CSharp`,
  "[HxOut]::Get()",
].join("\n");

/** Checks whether the value is a floor output. */
export function isFloorOutput(name: string | null): boolean {
  if (!name) return false;
  const lower = name.toLowerCase();
  return FLOOR_WORDS.some((word) => lower.includes(word));
}

/** Implements the `windowsDefaultOutput` helper in the live listen player module. */
function windowsDefaultOutput(): string | null {
  try {
    const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_OUTPUT_SCRIPT], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 8000,
    });
    if (result.status !== 0 || typeof result.stdout !== "string") return null;
    return result.stdout.trim().split(/\r?\n/).at(-1)?.trim() || null;
  } catch {
    return null;
  }
}

/** Checks whether the value is a file. */
function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Finds the on path. */
function findOnPath(name: string): string | null {
  const folders = (process.env.PATH ?? "").split(delimiter);
  for (const folder of folders) {
    if (!folder) continue;
    const candidate = join(folder, name);
    if (isFile(candidate)) return candidate;
  }
  return null;
}

/** Implements the `linuxCommand` helper in the live listen player module. */
function linuxCommand(path: string): PlaybackCommand | null {
  const choices: { name: string; args: string[] }[] = [
    { name: "aplay", args: ["-q"] },
    { name: "paplay", args: [] },
    { name: "ffplay", args: ["-nodisp", "-autoexit", "-loglevel", "quiet"] },
  ];
  for (const choice of choices) {
    const file = findOnPath(choice.name);
    if (file) return { file, args: [...choice.args, path] };
  }
  return null;
}

/** Implements the `playbackCommand` helper in the live listen player module. */
export function playbackCommand(platform: NodeJS.Platform, path: string): PlaybackCommand | null {
  if (platform === "win32") {
    return {
      file: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_PLAY],
      env: { ...process.env, HX_AB_LISTEN_WAV: path },
    };
  }
  if (platform === "darwin") return { file: "afplay", args: [path] };
  if (platform === "linux") return linuxCommand(path);
  return null;
}

export class DefaultListenPlayer implements ListenPlayer {
  private readonly platform: NodeJS.Platform;
  private readonly outputName: () => string | null;
  private readonly spawnProcess: ListenSpawn;
  private child: ChildProcess | null = null;
  private stopped = false;

  /** Initializes the DefaultListenPlayer instance and its dependencies. */
  constructor(options: DefaultListenPlayerOptions = {}) {
    this.platform = options.platform ?? process.platform;
    this.outputName = options.outputName ?? (() => (this.platform === "win32" ? windowsDefaultOutput() : null));
    this.spawnProcess = options.spawnProcess ?? ((command, args, settings) => spawn(command, args, settings));
  }

  /** Implements the `play` helper in the live listen player module. */
  play(path: string): Promise<void> {
    this.stop();
    const name = this.outputName();
    if (isFloorOutput(name)) {
      return Promise.reject(
        new Error(
          `Windows plays sound on "${name}", the Floor. Choose your PC's speakers or headphones ` +
            "as the default output in Windows, then listen again.",
        ),
      );
    }
    const command = playbackCommand(this.platform, path);
    if (!command) return Promise.reject(new Error(UNAVAILABLE));
    return this.spawnPlayback(command);
  }

  /** Implements the `stop` operation. */
  stop(): void {
    this.stopped = true;
    const child = this.child;
    this.child = null;
    if (child && child.exitCode === null) child.kill();
  }

  /** Implements the `spawnPlayback` helper in the live listen player module. */
  private spawnPlayback(command: PlaybackCommand): Promise<void> {
    this.stopped = false;
    return new Promise((resolvePlay, rejectPlay) => {
      const child = this.spawnProcess(command.file, command.args, {
        stdio: "ignore",
        windowsHide: true,
        ...(command.env ? { env: command.env } : {}),
      });
      this.child = child;
      let finished = false;
      /** Implements the `finish` helper in the live listen player module. */
      const finish = (error?: Error): void => {
        if (finished) return;
        finished = true;
        if (this.child === child) this.child = null;
        if (error) rejectPlay(error);
        else resolvePlay();
      };
      child.once("error", (error) => finish(error));
      child.once("close", (code) => {
        finish(code && !this.stopped ? new Error("The playback failed.") : undefined);
      });
    });
  }
}
