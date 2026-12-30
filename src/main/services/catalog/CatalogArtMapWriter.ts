// Writes the generated Floor art map into a staging generation from the merged member buffers.

import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

import { buildFloorArtMap } from "./CatalogArtMap";
import { ImportCancelled } from "./CatalogImportResults";
import { sha256Hex } from "./CatalogStoreFiles";

export interface FloorArtMapWrite {
  file: string;
  bytes: number;
  sha256: string;
  pictureSet: string;
}

/** Parse optional metadata JSON that the source reader already validated; null on unexpected trouble. */
function parseJson(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString("utf8")) as unknown;
  } catch {
    return null;
  }
}

/** Generate the application-owned Floor art map into the candidate and return its manifest record. */
export async function writeFloorArtMap(
  staging: string,
  members: ReadonlyMap<string, Buffer>,
  rendererRoot: string,
  signal?: AbortSignal,
): Promise<FloorArtMapWrite> {
  if (signal?.aborted) throw new ImportCancelled();
  const catalog = members.get("HX_ModelCatalog.json");
  const symbols = members.get("Helix.sym");
  const iconsPath = path.join(rendererRoot, "static", "img", "helix_model_icons", "icons.json");
  let icons: unknown = null;
  try {
    icons = JSON.parse(await fs.readFile(iconsPath, "utf8"));
  } catch {
    icons = null;
  }
  const empty = Buffer.alloc(0);
  const map = buildFloorArtMap({
    catalog: catalog ? parseJson(catalog) : null,
    symbols: symbols ? parseJson(symbols) : null,
    icons,
    inputs: {
      catalogSha256: sha256Hex(catalog ?? empty),
      symbolsSha256: sha256Hex(symbols ?? empty),
      iconsSha256: sha256Hex(Buffer.from(JSON.stringify(icons ?? null))),
    },
    pictureExists: (relative) => existsSync(path.join(rendererRoot, relative)),
  });
  const bytes = Buffer.from(JSON.stringify(map), "utf8");
  await fs.writeFile(path.join(staging, "derived", "floor-art-map.json"), bytes);
  return { file: "floor-art-map.json", bytes: bytes.byteLength, sha256: sha256Hex(bytes), pictureSet: map.pictureSet };
}
