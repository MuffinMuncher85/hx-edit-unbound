// Keeps the Floor's last valid Model Names choice for this app; it is used immediately, while a locally remembered
// value is only the restart fallback until a new reading arrives.

import {
  floorModelNameChoice,
  modelNameChoice,
  type ModelNameChoice,
} from "../../../domain/backend/catalog/namCatalog";
import type { SettingsReading } from "../../../shared/types/floorSettings";

const STORAGE_KEY = "hx-unbound-floor-model-names";

interface NameStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Resolves the naming shown by the Workbench and Focus Mode from the latest Floor reading or fallback. */
export class NamePreferenceService {
  private lastValid: ModelNameChoice | null;

  constructor(private readonly storage?: NameStorage) {
    const saved = storage?.getItem(STORAGE_KEY);
    this.lastValid = saved === "real" || saved === "helix" ? saved : null;
  }

  /** Adopts a freshly observed Floor choice and returns the currently effective choice. */
  observe(reading: SettingsReading): ModelNameChoice | null {
    const choice = floorModelNameChoice(reading);
    if (choice) {
      this.lastValid = choice;
      this.storage?.setItem(STORAGE_KEY, choice);
    }
    return this.lastValid;
  }

  /** Returns the last valid Floor choice, which survives an invalid reading as the restart fallback. */
  current(): ModelNameChoice | null {
    return this.lastValid;
  }

  /** The Floor's known choice wins; a local Real gear names preference cannot override it. */
  effective(localSettings: unknown): ModelNameChoice {
    return modelNameChoice(localSettings, this.lastValid);
  }
}

export const namePreferenceService = new NamePreferenceService(
  typeof localStorage === "undefined" ? undefined : localStorage,
);
