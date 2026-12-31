import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

function python(): { command: string; args: string[] } | null {
  const candidates =
    process.platform === "win32"
      ? [
          { command: resolve(".venv", "Scripts", "python.exe"), args: [] },
          { command: "python", args: [] },
        ]
      : [
          { command: resolve(".venv", "bin", "python"), args: [] },
          { command: "python3", args: [] },
        ];
  return (
    candidates.find((candidate) => {
      try {
        execFileSync(candidate.command, ["--version"], { stdio: "ignore" });
        return true;
      } catch {
        return false;
      }
    }) ?? null
  );
}

describe("Phase 6 bundle layout", () => {
  it("stages the slim worker and tools", () => {
    const interpreter = python();
    if (!interpreter) return;
    const output = mkdtempSync(join(tmpdir(), "hx-bundle-layout-"));
    try {
      const result = spawnSync(
        interpreter.command,
        [...interpreter.args, resolve("scripts", "bundle-backend.py"), "--skip-runtime", "--output", output],
        { cwd: resolve("."), encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
      );
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
      expect(existsSync(join(output, "src"))).toBe(false);
      expect(existsSync(join(output, "art"))).toBe(false);
      expect(existsSync(join(output, "sidecar", "nam", "server.py"))).toBe(true);
      expect(existsSync(join(output, "sidecar", "nam", "nam_convert.py"))).toBe(true);
      expect(existsSync(join(output, "sidecar", "nam", "tests"))).toBe(false);
      expect(existsSync(join(output, "sidecar", "nam", "requirements-dev.txt"))).toBe(false);
      expect(existsSync(join(output, "sidecar", "nam", "requirements-train.txt"))).toBe(true);
      expect(existsSync(join(output, "lib", "nam"))).toBe(false);
      expect(existsSync(join(output, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py"))).toBe(true);
      expect(existsSync(join(output, "lib", "hx-unbound-floor", "helix-floor", "floor", "auto", "floor_look.py"))).toBe(
        true,
      );
      const manifest = JSON.parse(readFileSync(join(output, "manifest.json"), "utf8")) as Record<string, unknown>;
      expect(manifest["requirements"]).toBe("sidecar/nam/requirements-train.txt");
      expect(manifest).not.toHaveProperty("art");
      expect(manifest["sourceRevisions"]).toMatchObject({
        sidecar: expect.any(String),
        converter: expect.any(String),
      });
    } finally {
      rmSync(output, { recursive: true, force: true });
    }
  });
});
