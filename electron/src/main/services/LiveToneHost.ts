// The live session's TONE3000 host: the persistent NAM library as the capture mirror, the same sidecar
// converter as the live library, the saved key and the persistent tone-link file.

import path from "node:path";

import { inspectPayload } from "../../domain/backend/live/floorInventory";
import type { NamConverterPort, TonePort } from "../../domain/backend/session/types";
import {
  ToneSession,
  ToneSessionPort,
  type ToneBrowserOpener,
  type ToneClient,
  type ToneConverter,
  type ToneFetch,
  type ToneLibraryAdapter,
} from "../../domain/backend/tone3000";
import type { LibraryRepository } from "./LibraryRepository";
import { createToneHostClient } from "./ToneHostClient";
import { ToneLinkStore } from "./ToneLinkStore";
import type { IToneKeyStore } from "./ToneKeyStore";

export interface LiveToneHostOptions {
  keyStore: Pick<IToneKeyStore, "keyFile" | "readKey">;
  openBrowser: ToneBrowserOpener;
  converter?: NamConverterPort;
  fetch?: ToneFetch;
  client?: ToneClient;
  keyLocation?: string;
}

export interface LiveToneHost {
  port: TonePort;
  close(): Promise<void>;
}

/** Implements the `repositoryLibrary` helper in the live tone host module. */
function repositoryLibrary(repository: LibraryRepository): ToneLibraryAdapter {
  return {
    /** Adds the data. */
    addData(data, fileName, details) {
      return repository.addData(data, fileName, {
        name: details.name,
        gear: details.gear,
        source: details.source,
      });
    },
    /** Registers the payload. */
    registerPayload(identity, wav) {
      repository.registerPayloadId(identity, inspectPayload(wav).contentId);
    },
    /** Implements the `remove` operation. */
    remove(identity) {
      repository.remove(identity);
    },
  };
}

/** Implements the `converterFrom` helper in the live tone host module. */
function converterFrom(converter: NamConverterPort | undefined): ToneConverter {
  return {
    /** Implements the `convert` operation. */
    convert(data, fileName) {
      if (!converter || !converter.available()) {
        throw new Error("The NAM converter is not available for TONE3000 captures.");
      }
      return converter.convert(data, fileName);
    },
  };
}

/** Creates the live tone host. */
export function createLiveToneHost(repository: LibraryRepository, options: LiveToneHostOptions): LiveToneHost {
  const links = new ToneLinkStore(path.join(path.dirname(options.keyStore.keyFile()), "tone-links.json"));
  const session = new ToneSession({
    client: options.client ?? createToneHostClient({ ...(options.fetch ? { fetch: options.fetch } : {}) }),
    library: repositoryLibrary(repository),
    converter: converterFrom(options.converter),
    /** Reads the publishable key. */
    readPublishableKey: () => options.keyStore.readKey(),
    keyLocation: options.keyLocation ?? "the TONE3000 window",
    openBrowser: options.openBrowser,
    links: {
      /** Remembers a TONE3000 link for later reuse. */
      remember: (modelId, url) => links.remember(modelId, url),
    },
  });
  return {
    port: new ToneSessionPort(session),
    /** Implements the `close` operation. */
    close: () => session.close(),
  };
}
