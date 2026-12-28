// HX Unbound Floor look and Art packs DTOs.

export interface Scene {
  name?: string;
  [key: string]: unknown;
}

export interface ArtPack {
  id?: string;
  name?: string;
  [key: string]: unknown;
}

export interface FloorLookState {
  scenes?: Scene[];
  packs?: ArtPack[];
  [key: string]: unknown;
}
