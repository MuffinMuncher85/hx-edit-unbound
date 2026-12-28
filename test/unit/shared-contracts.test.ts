import { describe, expect, it } from 'vitest';

import { IPC_CHANNELS } from '../../src/shared/ipc/channels';
import { isClientCommand } from '../../src/shared/protocol/commands';

describe('shared IPC contract', () => {
  it('keeps every channel unique and prefixed', () => {
    const channels = Object.values(IPC_CHANNELS);
    expect(new Set(channels).size).toBe(channels.length);
    expect(channels.every((channel) => channel.startsWith('hx:'))).toBe(true);
  });

  it('accepts known commands and rejects malformed asks', () => {
    expect(isClientCommand({ name: 'select', value: { dsp: 0, id: 'block0' } })).toBe(true);
    expect(isClientCommand({ name: 'not-a-command', value: null })).toBe(false);
    expect(isClientCommand({ value: 1 })).toBe(false);
    expect(isClientCommand(null)).toBe(false);
  });
});
