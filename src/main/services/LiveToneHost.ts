// The live session's TONE3000 host: the persistent NAM library as the capture mirror, the same sidecar
// converter as the live library, the saved key and the persistent tone-link file.

import path from 'node:path';

import { inspectPayload } from '../../domain/backend/live/floorInventory';
import type { NamConverterPort, TonePort } from '../../domain/backend/session/types';
import {
  ToneSession,
  ToneSessionPort,
  type ToneBrowserOpener,
  type ToneClient,
  type ToneConverter,
  type ToneFetch,
  type ToneLibraryAdapter,
} from '../../domain/backend/tone3000';
import type { LibraryRepository } from './LibraryRepository';
import { createToneHostClient } from './ToneHostClient';
import { ToneLinkStore } from './ToneLinkStore';
import type { IToneKeyStore } from './ToneKeyStore';

export interface LiveToneHostOptions {
  keyStore: Pick<IToneKeyStore, 'keyFile' | 'readKey'>;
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

function repositoryLibrary(repository: LibraryRepository): ToneLibraryAdapter {
  return {
    addData(data, fileName, details) {
      return repository.addData(data, fileName, {
        name: details.name,
        gear: details.gear,
        source: details.source,
      });
    },
    registerPayload(identity, wav) {
      repository.registerPayloadId(identity, inspectPayload(wav).contentId);
    },
    remove(identity) {
      repository.remove(identity);
    },
  };
}

function converterFrom(converter: NamConverterPort | undefined): ToneConverter {
  return {
    convert(data, fileName) {
      if (!converter || !converter.available()) {
        throw new Error('The NAM converter is not available for TONE3000 captures.');
      }
      return converter.convert(data, fileName);
    },
  };
}

export function createLiveToneHost(
  repository: LibraryRepository,
  options: LiveToneHostOptions,
): LiveToneHost {
  const links = new ToneLinkStore(path.join(path.dirname(options.keyStore.keyFile()), 'tone-links.json'));
  const session = new ToneSession({
    client: options.client ?? createToneHostClient({ ...(options.fetch ? { fetch: options.fetch } : {}) }),
    library: repositoryLibrary(repository),
    converter: converterFrom(options.converter),
    readPublishableKey: () => options.keyStore.readKey(),
    keyLocation: options.keyLocation ?? 'the TONE3000 window',
    openBrowser: options.openBrowser,
    links: { remember: (modelId, url) => links.remember(modelId, url) },
  });
  return {
    port: new ToneSessionPort(session),
    close: () => session.close(),
  };
}
