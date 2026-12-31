// The NAM models the session adds from the firmware's identify reply.

import { NAM_TINT } from "../catalog/focusParameters";
import { clone } from "./bytes";
import type { SessionCatalog, SessionCatalogModel } from "./types";

const NAM_NAMES: Readonly<Record<string, string>> = {
  HD2_AmpNAMLite: "NAM A2 Lite",
  HD2_AmpNAMPedal: "NAM Pedal",
  HD2_AmpNAMLite16: "NAM Lite 16",
  HD2_AmpNAMLite14: "NAM Lite 14",
  HD2_AmpNAMA2Full: "NAM A2 Full",
  HD2_AmpNAMEngine: "NAM Engine",
};

const NAM_COSTS: Readonly<Record<string, number>> = {
  HD2_AmpNAMLite: 36.0,
  HD2_AmpNAMPedal: 7.5,
  HD2_AmpNAMLite16: 28.0,
  HD2_AmpNAMLite14: 25.75,
  HD2_AmpNAMA2Full: 1.0,
  HD2_AmpNAMEngine: 75.0,
};

/** Ensures the NAM models. */
export function ensureNamModels(catalog: SessionCatalog): void {
  const models = catalog.models ?? (catalog.models = {});
  const loads = catalog.loads ?? (catalog.loads = {});
  const amp = Object.values(models).find((model) => model.key === "amp");
  for (const symbol of catalog.nam ?? []) {
    if (!(symbol in models) && amp) addNamModel(models, symbol, amp);
    if (!(symbol in loads) && symbol in NAM_COSTS) loads[symbol] = NAM_COSTS[symbol] ?? 0;
  }
}

/** Adds the NAM model. */
function addNamModel(models: Record<string, SessionCatalogModel>, symbol: string, amp: SessionCatalogModel): void {
  const model = clone(amp);
  Object.assign(model, {
    name: NAM_NAMES[symbol] ?? "NAM capture",
    category: "NAM",
    key: "amp",
    tint: [...NAM_TINT],
    bypass: true,
  });
  models[symbol] = model;
}
