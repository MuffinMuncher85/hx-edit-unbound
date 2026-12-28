import { describe, expect, it, vi } from 'vitest';

import { emptySnapshot, ServerSnapshotStore } from '../../src/renderer/workbench/services/ServerSnapshotStore';

describe('ServerSnapshotStore', () => {
  it('starts empty and applies catalog, state and notices in place', () => {
    const store = new ServerSnapshotStore({ visible: true });
    expect(store.current.catalog).toBeNull();
    expect(store.current.visible).toBe(true);
    store.applyMessage({ type: 'catalog', catalog: { nam: ['NAM'] } });
    store.applyMessage({ type: 'state', state: { blocks: [] } });
    store.applyMessage({ type: 'notice', text: 'Saved' });
    expect(store.current.catalog).toEqual({ nam: ['NAM'] });
    expect(store.current.state).toEqual({ blocks: [] });
    expect(store.current.notice).toBe('Saved');
  });

  it('notifies subscribers and normalizes lists and session trays', () => {
    const store = new ServerSnapshotStore({ visible: true });
    const listener = vi.fn();
    store.subscribe(listener);
    store.applyMessage({ type: 'pins', pins: ['0:1', 3, null] });
    store.applyMessage({ type: 'shown', shown: false });
    store.applyMessage({ type: 'session', kind: 'tone', data: { trial: 2 } });
    expect(store.current.pins).toEqual(['0:1']);
    expect(store.current.visible).toBe(false);
    expect(store.current.toneTray).toEqual({ trial: 2 });
    store.applyMessage({ type: 'session', kind: 'toneEnded' });
    expect(store.current.toneTray).toBeNull();
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('ignores malformed messages', () => {
    const store = new ServerSnapshotStore({ visible: true });
    store.applyMessage(null);
    store.applyMessage({ type: 'unknown' });
    expect(store.current).toEqual(emptySnapshot(true));
  });
});
