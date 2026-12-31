import { describe, expect, it } from "vitest";

import { chooseSessionMode } from "../../src/main/app/SessionMode";

describe("session mode selection", () => {
  it("honours the explicit TypeScript demo override and ignores the retired Python selectors", async () => {
    const detect = async (): Promise<null> => null;
    await expect(chooseSessionMode({ HX_UNBOUND_TS_DEMO: "1" }, detect)).resolves.toMatchObject({ mode: "ts-demo" });
    await expect(chooseSessionMode({ HX_UNBOUND_TS_DEMO: "0" }, detect)).resolves.toMatchObject({ mode: "ts-demo" });
    await expect(chooseSessionMode({ HX_UNBOUND_FORCE_PYTHON: "1" }, detect)).resolves.toMatchObject({
      mode: "ts-demo",
    });
  });

  it("uses the TypeScript demo when no editable Helix is present", async () => {
    await expect(chooseSessionMode({}, async () => null)).resolves.toMatchObject({ mode: "ts-demo" });
  });

  it("uses the TypeScript live session when an editable Helix is detected", async () => {
    await expect(chooseSessionMode({}, async () => ({ product: 0x4248 }))).resolves.toMatchObject({ mode: "live" });
  });

  it("falls back to the TypeScript demo when USB detection fails", async () => {
    await expect(
      chooseSessionMode({}, async () => {
        throw new Error("usb unavailable");
      }),
    ).resolves.toMatchObject({ mode: "ts-demo" });
  });
});
