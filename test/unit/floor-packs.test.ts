import { describe, expect, it } from "vitest";

import * as floorPacks from "../../src/renderer/floor_packs/index";

describe("floor packs view models", () => {
  it("exports the Art packs and Floor chip views", () => {
    expect(Object.keys(floorPacks).sort()).toEqual(["ArtPacks", "FloorChip", "chipView", "packsView", "tabDot"]);
    expect(floorPacks.packsView({}).card.title).toBe("Reading what is on your Floor…");
    expect(floorPacks.tabDot({ chip: { key: "behind" } })).toBe(true);
  });
});
