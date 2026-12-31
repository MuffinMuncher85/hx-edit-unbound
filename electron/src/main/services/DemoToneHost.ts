// The TypeScript demo's TONE3000 host: key and link files, the browser OAuth flow and the in-memory
// demo-library mirror. The selection state machine itself is the domain ToneSession.

import path from "node:path";

import type { DemoSessionService } from "../../domain/backend";
import type { NamConverterPort, TonePort } from "../../domain/backend/session/types";
import {
  ToneSession,
  ToneSessionPort,
  type ToneBrowserOpener,
  type ToneClient,
  type ToneFetch,
  type ToneLibraryAdapter,
} from "../../domain/backend/tone3000";
import { sha256 } from "../../domain/backend/session/sha256";
import { createToneHostClient } from "./ToneHostClient";
import { ToneLinkStore } from "./ToneLinkStore";
import type { IToneKeyStore } from "./ToneKeyStore";

export interface DemoHostToneOptions {
  keyStore: Pick<IToneKeyStore, "keyFile" | "readKey">;
  openBrowser: ToneBrowserOpener;
  namConverter?: NamConverterPort;
  fetch?: ToneFetch;
  client?: ToneClient;
  keyLocation?: string;
}

/** Implements the `demoLibrary` helper in the demo tone host module. */
function demoLibrary(session: DemoSessionService): ToneLibraryAdapter {
  return {
    /** Adds the data. */
    addData(data, _fileName, details) {
      const identity = sha256(data);
      const isNew = !(identity in session.libraryEntries);
      session.adoptToneCapture(identity, data, {
        name: details.name,
        ...(details.gear ? { gear: details.gear } : {}),
        source: details.source,
      });
      return { identity, isNew };
    },
    /** Registers the payload. */
    registerPayload() {
      // The demo keeps the downloaded NAM source only; the converted payload lives in the live library.
    },
    /** Implements the `remove` operation. */
    remove(identity) {
      session.removeToneCapture(identity);
    },
  };
}

/** Implements the `converterFrom` helper in the demo tone host module. */
function converterFrom(namConverter: NamConverterPort | undefined): {
  convert(data: Uint8Array, fileName: string): Uint8Array | Promise<Uint8Array>;
} {
  return {
    /** Implements the `convert` operation. */
    convert(data, fileName) {
      if (!namConverter) throw new Error("The NAM converter is not available for TONE3000 captures.");
      return namConverter.convert(data, fileName);
    },
  };
}

/** Creates the demo tone port. */
export function createDemoTonePort(session: DemoSessionService, options: DemoHostToneOptions): TonePort {
  const links = new ToneLinkStore(path.join(path.dirname(options.keyStore.keyFile()), "tone-links.json"));
  const toneSession = new ToneSession({
    client: options.client ?? createToneHostClient({ ...(options.fetch ? { fetch: options.fetch } : {}) }),
    library: demoLibrary(session),
    converter: converterFrom(options.namConverter),
    /** Reads the publishable key. */
    readPublishableKey: () => options.keyStore.readKey(),
    keyLocation: options.keyLocation ?? "the TONE3000 window",
    openBrowser: options.openBrowser,
    links: {
      /** Remembers a TONE3000 link for later reuse. */
      remember: (modelId, url) => links.remember(modelId, url),
    },
  });
  return new ToneSessionPort(toneSession);
}
