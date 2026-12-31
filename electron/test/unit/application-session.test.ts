import { beforeEach, describe, expect, it, vi } from "vitest";

import { startApplicationSession, type SessionInput } from "../../src/main/app/ApplicationSession";

const { events } = vi.hoisted(() => ({ events: [] as string[] }));

vi.mock("../../src/main/services/UsbHardwareService", () => ({
  UsbHardwareService: class {
    async detect(): Promise<unknown> {
      events.push("detect");
      return { product: 0x4248 };
    }
    async dispose(): Promise<void> {
      events.push("dispose");
    }
  },
}));

vi.mock("../../src/main/app/TsLiveBootstrap", () => ({
  TsLiveBootstrap: class {
    async start(): Promise<unknown> {
      events.push("live-start");
      return { api: {}, client: {}, boot: { demo: false, live: true } };
    }
  },
}));

vi.mock("../../src/main/app/TsDemoBootstrap", () => ({
  TsDemoBootstrap: class {
    async start(): Promise<unknown> {
      events.push("demo-start");
      return { api: {}, boot: { demo: true, live: false } };
    }
  },
}));

function sessionInput(): SessionInput {
  return {
    app: { isPackaged: true },
    messageDialog: {},
    paths: {},
    configStore: { load: () => ({}), save: () => undefined },
    logger: { log: () => "" },
    env: {},
    appName: "test",
    toneKey: {},
    shell: {},
  } as unknown as SessionInput;
}

describe("application session startup", () => {
  beforeEach(() => {
    events.length = 0;
  });

  it("keeps the detection worker alive until the live session has opened", async () => {
    const started = await startApplicationSession(sessionInput());

    expect(started.liveClient).not.toBeNull();
    expect(events).toEqual(["detect", "live-start", "dispose"]);
  });
});
