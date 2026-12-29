import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (file: string): string => readFileSync(resolve(file), "utf8");

describe("Phase 6 runtime retirement", () => {
  it("keeps only the TypeScript demo and live session hosts", () => {
    const mode = source("src/main/app/SessionMode.ts");
    expect(mode).not.toContain("python");
    expect(source("src/main/app/Application.ts")).toContain("liveFixtureRequested");
    expect(source("src/main/app/LiveFixture.ts")).toContain("!isPackaged");
    expect(mode).not.toContain("HX_UNBOUND_FORCE_PYTHON");
    const app = source("src/main/app/Application.ts");
    expect(app).not.toContain("BackendBootstrap");
    expect(app).not.toContain("BackendProcessManager");
    expect(app).not.toContain("backendUrl");
    expect(app).not.toContain("HX_UNBOUND_FORCE_PYTHON");
    expect(app).not.toContain("netFetch");
    expect(existsSync("src/main/app/BackendBootstrap.ts")).toBe(false);
    expect(existsSync("src/main/services/BackendProcessManager.ts")).toBe(false);
    expect(existsSync("test/backend.test.js")).toBe(false);
    expect(existsSync("test/backend-smoke.test.js")).toBe(false);
  });

  it("has no legacy HTTP fallback in the protocol or session IPC", () => {
    const protocol = source("src/main/services/AppProtocolService.ts");
    expect(protocol).not.toContain("backendUrl");
    expect(protocol).not.toContain("proxy(");
    expect(protocol).not.toContain("fetchImpl");
    expect(protocol).toContain("localApi.handle(request)");
    const session = source("src/main/ipc/SessionIpcController.ts");
    expect(session).not.toContain("getBackendUrl");
    expect(session).not.toContain("fetchImpl");
    expect(session).toContain("localApi.handle");
  });

  it("points the standard setup and test gates at the slim sidecar", () => {
    const setup = source("scripts/setup-dependencies.mjs");
    expect(setup).toContain('"sidecar", "nam", "requirements-dev.txt"');
    expect(setup).not.toContain("lib/legacy/requirements");
    expect(source("pyproject.toml")).toContain('testpaths = ["sidecar/nam/tests"]');
    const layout = source("test/layout.test.js");
    expect(layout).not.toContain("BackendBootstrap");
    expect(layout).not.toContain("BackendProcessManager");
  });
});
