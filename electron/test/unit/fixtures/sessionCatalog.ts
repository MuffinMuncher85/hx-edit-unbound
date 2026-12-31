import catalogJson from './session-catalog.json';
import type { SessionCatalog } from '../../../src/domain/backend';

export function sessionCatalog(): SessionCatalog {
  return structuredClone(catalogJson) as SessionCatalog;
}

export function namBytes(metadata: Record<string, unknown> = { gear_type: 'amp' }, weights = [0.0]): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ architecture: 'WaveNet', config: {}, weights, metadata }));
}

export function plainNamBytes(): Uint8Array {
  return new TextEncoder().encode('{"architecture":"WaveNet","config":{},"weights":[0.0]}');
}
