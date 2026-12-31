import { describe, expect, it } from "vitest";
import { encode } from "@msgpack/msgpack";

import { clean, loadMessagePack } from "../../src/domain/backend/catalog";

describe("HX Edit catalog msgpack", () => {
  const source = { "model\0": { symbolicID: "Amp\0", "params\0": [{ id: "Drive\0" }] }, list: ["one\0", "two"] };

  it("decodes msgpack as objects and leaves raw NUL keys intact by default", () => {
    const bytes = encode(source);
    const raw = loadMessagePack<Record<string, unknown>>(bytes);
    expect(Object.keys(raw)).toContain("model\0");
    expect(raw["model\0"]).toEqual(source["model\0"]);
  });

  it("cleans every string recursively when asked", () => {
    const value = loadMessagePack<Record<string, unknown>>(encode(source), { cleanStrings: true });
    expect(value).toEqual({ model: { symbolicID: "Amp", params: [{ id: "Drive" }] }, list: ["one", "two"] });
  });

  it("clean is generic and idempotent", () => {
    expect(clean({ "a\0": "b\0\0", c: [1, "d\0"] })).toEqual({ a: "b", c: [1, "d"] });
    expect(clean("plain")).toBe("plain");
    expect(clean(null)).toBeNull();
  });
});
