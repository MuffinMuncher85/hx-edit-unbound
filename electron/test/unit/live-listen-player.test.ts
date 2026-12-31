import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChildProcess } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DefaultListenPlayer, isFloorOutput, playbackCommand } from "../../src/main/services/LiveListenPlayer";

const roots: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

class FakeChild extends EventEmitter {
  exitCode: number | null = null;
  signalCode: string | null = null;
  killed = false;

  kill(): boolean {
    this.killed = true;
    this.exitCode = 0;
    this.emit("close", 0, null);
    return true;
  }
}

function harness(platform: NodeJS.Platform = "darwin", outputName: () => string | null = () => "Speakers") {
  const children: FakeChild[] = [];
  const calls: { command: string; args: string[] }[] = [];
  const player = new DefaultListenPlayer({
    platform,
    outputName,
    spawnProcess: (command, args) => {
      calls.push({ command, args });
      const child = new FakeChild();
      children.push(child);
      return child as unknown as ChildProcess;
    },
  });
  return { player, children, calls };
}

describe("ListenPlayer command selection", () => {
  it("uses the PC command on macOS and PowerShell on Windows", () => {
    expect(playbackCommand("darwin", "/x.wav")).toEqual({ file: "afplay", args: ["/x.wav"] });
    const windows = playbackCommand("win32", "/x.wav");
    expect(windows?.file).toBe("powershell.exe");
    expect(windows?.args).toContain("-NoProfile");
    expect(windows?.env?.HX_AB_LISTEN_WAV).toBe("/x.wav");
    expect(playbackCommand("freebsd", "/x.wav")).toBeNull();
  });

  it("selects the first available Linux player and returns null when none exists", () => {
    const bin = mkdtempSync(join(tmpdir(), "hx-listen-bin-"));
    roots.push(bin);
    vi.stubEnv("PATH", bin);
    expect(playbackCommand("linux", "/x.wav")).toBeNull();
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "aplay"), "");
    expect(playbackCommand("linux", "/x.wav")).toEqual({ file: join(bin, "aplay"), args: ["-q", "/x.wav"] });
  });

  it("recognises Line 6 and Helix output names", () => {
    expect(isFloorOutput("Line 6 Helix")).toBe(true);
    expect(isFloorOutput("HELIX Audio")).toBe(true);
    expect(isFloorOutput("MacBook Speakers")).toBe(false);
    expect(isFloorOutput(null)).toBe(false);
  });
});

describe("DefaultListenPlayer", () => {
  it("refuses to play on a known Floor output before spawning anything", async () => {
    const h = harness("win32", () => "Line 6 Helix");
    await expect(h.player.play("/x.wav")).rejects.toThrow(/Choose your PC's speakers or headphones/);
    expect(h.calls).toEqual([]);
  });

  it("plays on an unidentified output and stops the child on request", async () => {
    const h = harness("win32", () => null);
    const playing = h.player.play("/x.wav");
    expect(h.calls[0]?.command).toBe("powershell.exe");
    expect(h.calls[0]?.args).toContain("-Command");
    h.children[0]?.emit("close", 0, null);
    await playing;
    const second = h.player.play("/y.wav");
    h.player.stop();
    expect(h.children[1]?.killed).toBe(true);
    await second;
  });

  it("reports a playback process error", async () => {
    const h = harness();
    const playing = h.player.play("/x.wav");
    h.children[0]?.emit("error", new Error("boom"));
    await expect(playing).rejects.toThrow("boom");
  });
});
