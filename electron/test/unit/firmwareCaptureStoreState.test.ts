import { describe, expect, it } from "vitest";

import {
  applyStoreReading,
  markStoreWriteUnknown,
  newStoreView,
  parseStoreListing,
} from "../../src/domain/backend/firmware/captureStoreState";

describe("capture store listing state", () => {
  it("accepts a complete valid list and retains its current connection", () => {
    const parsed = parseStoreListing("connection-a", [{ number: 1, kind: "original", name: "Amp", identity: "sha" }]);
    expect(parsed.status).toBe("complete");
    if (parsed.status === "complete") expect(parsed.list.entries[0]?.number).toBe(1);
  });

  it("does not turn an invalid or duplicate list into an empty store", () => {
    expect(parseStoreListing("a", null).status).toBe("unreadable");
    expect(
      parseStoreListing("a", [
        { number: 2, kind: "original", name: "One", identity: "a" },
        { number: 2, kind: "original", name: "Two", identity: "b" },
      ]).status,
    ).toBe("unreadable");
    expect(parseStoreListing("a", [{ number: 129, kind: "original", name: "One", identity: "a" }]).status).toBe(
      "unreadable",
    );
  });

  it("clears entries after an unreadable read and rejects a list from another connection", () => {
    let view = newStoreView("a");
    const good = parseStoreListing("a", [{ number: 4, kind: "full", name: "Amp", identity: "id" }]);
    view = applyStoreReading(view, good);
    expect(view.status).toBe("current");
    view = applyStoreReading(view, parseStoreListing("a", [{ number: 5, kind: "full", name: "Amp", identity: "id" }]));
    expect(view.entries[0]?.number).toBe(5);
    view = applyStoreReading(view, parseStoreListing("a", null));
    expect(view.entries).toEqual([]);
    view = applyStoreReading(newStoreView("a"), parseStoreListing("b", []));
    expect(view.status).toBe("unreadable");
  });

  it("removes a number from unknown writes only after a fresh read resolves it", () => {
    const view = markStoreWriteUnknown(newStoreView("a"), 8);
    expect(view.unknownWrites).toContain(8);
    expect(view.entries).toEqual([]);
  });
});
