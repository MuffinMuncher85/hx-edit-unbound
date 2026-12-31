import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

describe("source shape audit", () => {
  it("keeps code lines, methods and nesting within the recorded SPEC baseline", () => {
    const result = spawnSync(process.execPath, [resolve("scripts/audit-shape.mjs")], {
      cwd: resolve("."),
      encoding: "utf8",
    });
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
  }, 30_000);

  it("has no remaining code-line allowances", () => {
    const baseline = JSON.parse(readFileSync(resolve("config/shape-baseline.json"), "utf8")) as {
      lineBaseline?: string[];
    };
    expect(baseline.lineBaseline ?? []).toEqual([]);
  });
});
