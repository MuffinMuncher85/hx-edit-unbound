import { describe, expect, it } from "vitest";

import { ensureNamModels } from "../../src/domain/backend/session/namModels";
import type { SessionCatalog } from "../../src/domain/backend/session/types";

describe("session NAM model coverage", () => {
  it("adds Full and its engine with their names and reported load costs", () => {
    const catalog = {
      nam: ["HD2_AmpNAMLite", "HD2_AmpNAMLite16", "HD2_AmpNAMA2Full", "HD2_AmpNAMEngine"],
      models: { Amp: { name: "Amp", key: "amp", params: [] } },
    } as unknown as SessionCatalog;
    ensureNamModels(catalog);
    expect(catalog.models?.HD2_AmpNAMA2Full?.name).toBe("NAM A2 Full");
    expect(catalog.models?.HD2_AmpNAMEngine?.name).toBe("NAM Engine");
    expect(catalog.loads?.HD2_AmpNAMA2Full).toBe(1);
    expect(catalog.loads?.HD2_AmpNAMEngine).toBe(75);
    expect(catalog.models?.HD2_AmpNAMA2Full?.key).toBe("amp");
  });
});
