// The floor-pack views Focus mode embeds, typed for its look panel's send/state contract.

import type { ComponentType } from "react";
import ArtPacksViewRaw from "../../shared/components/FloorPacks/ArtPacksView";
import FloorChipRaw from "../../shared/components/FloorPacks/FloorChip";

export const FocusArtPacksView = ArtPacksViewRaw as unknown as ComponentType<{
  send: (doing: string, more?: Record<string, unknown>) => void;
  state: unknown;
}>;
export const FocusFloorChip = FloorChipRaw as unknown as ComponentType<{
  id?: string;
  send: (doing: string, more?: Record<string, unknown>) => void;
  state: unknown;
  onOpenPacks?: () => void;
}>;
