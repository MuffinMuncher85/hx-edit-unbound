import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  MAGIC,
  K_BODY,
  K_BODY_MODEL,
  K_MODEL_CAB,
  K_MODEL_LINKED,
  blockEnabled,
  blockModel,
  blockValues,
  decode,
  encode,
  grid,
  newBlock,
} from '../../src/domain/backend/helix/helixBlob';
import type { HlxPlan } from '../../src/domain/backend/helix';
import type { WireMap } from '../../src/domain/backend/helix';
import {
  createLiveNativePort,
  liveHlxSources,
  symbolEntries,
  LiveSessionService,
} from '../../src/domain/backend/live';
import type { LiveClock, LiveNativePortOptions } from '../../src/domain/backend/live';
import type { SessionCatalog } from '../../src/domain/backend/session/types';
import { FakeLiveEditor, liveCatalog } from './fixtures/liveSessionFixture';

const HELIX_RES = resolve('test/unit/fixtures/helix-res');

function fixtureBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve('test/unit/fixtures', name)));
}

function fixtureText(name: string): string {
  return readFileSync(resolve('test/unit/fixtures', name), 'utf8');
}

function helixSources(): ReturnType<typeof liveHlxSources> {
  return liveHlxSources(name => {
    try {
      return readFileSync(resolve(HELIX_RES, name), 'utf8');
    } catch {
      return undefined;
    }
  });
}

function helixSymbols(): ReturnType<typeof symbolEntries> {
  return symbolEntries(JSON.parse(readFileSync(resolve(HELIX_RES, 'Helix.sym'), 'utf8')));
}

function helixValueCounts(): Record<number, number> {
  const counts: Record<number, number> = {};
  helixSymbols().forEach((entry, index) => {
    counts[index] = entry.parameters.length;
  });
  return counts;
}

function syntheticCatalog(): SessionCatalog {
  const catalog = liveCatalog();
  catalog.models = {
    ...catalog.models,
    HD2_DelayTest: { name: 'Test Delay', key: 'delay', category: 'Delay', bypass: true, params: [] },
    HD2_ReverbTest: { name: 'Test Reverb', key: 'reverb', category: 'Reverb', bypass: true, params: [] },
    HD2_SendTest: { name: 'Test Send', key: 'sendreturn', category: 'Send/Return', bypass: true, params: [] },
    HD2_ThreeNote: { name: 'Three Note', key: 'pitch', category: 'Pitch/Synth', params: [] },
  };
  return catalog;
}

function importableHlx(): Uint8Array {
  const document = JSON.parse(fixtureText('helix-synthetic.hlx')) as {
    data: { tone: { dsp0: Record<string, unknown> } };
  };
  delete document.data.tone.dsp0['block2'];
  return new TextEncoder().encode(JSON.stringify(document));
}

class FakeClock implements LiveClock {
  seconds = 0;

  nowSeconds(): number {
    return this.seconds;
  }

  sleepSeconds(seconds: number): void {
    this.seconds += seconds;
  }
}

class NativeEditor extends FakeLiveEditor {
  readonly calls: string[] = [];
  failModelAt: number | null = null;
  ignoreParam: { block: number; index: number } | null = null;
  private readonly valueCounts: Record<number, number>;

  constructor(options: { blob: Uint8Array; name?: string; valueCounts: Record<number, number> }) {
    super({ blob: options.blob, name: options.name ?? 'Fixture' });
    this.valueCounts = options.valueCounts;
  }

  private changeBlob(change: (sections: WireMap) => void): void {
    const { sections } = decode(this.blob);
    change(sections);
    this.blob = encode(MAGIC, sections, this.blob);
    this.modified = true;
  }

  override clearBlock(block: number): void {
    this.calls.push(`clear:${block}`);
    super.clearBlock(block);
  }

  override setBlockModel(block: number, model: number, paired: number | null = null): void {
    this.calls.push(`model:${block}:${model}:${paired ?? -1}`);
    if (this.failModelAt === block) throw new Error('the unit refused the model command');
    const dsp = Math.floor(block / 20);
    const place = block % 20;
    this.changeBlob(sections => {
      const values = Array.from({ length: this.valueCounts[model] ?? 0 }, () => 0);
      const entry = newBlock(model, 17, values, true);
      const modelRef = (entry.get(K_BODY) as WireMap).get(K_BODY_MODEL) as WireMap;
      modelRef.set(K_MODEL_LINKED, paired !== null);
      modelRef.set(K_MODEL_CAB, paired === null ? -1 : paired);
      grid(sections, dsp)[place] = entry;
    });
  }

  override setBlockParam(block: number, index: number, value: boolean | number): void {
    this.calls.push(`param:${block}:${index}:${String(value)}`);
    if (this.ignoreParam?.block === block && this.ignoreParam.index === index) return;
    super.setBlockParam(block, index, value);
  }

  override setBlockEnabled(block: number, enabled: boolean): void {
    this.calls.push(`enabled:${block}:${String(enabled)}`);
    super.setBlockEnabled(block, enabled);
  }

  override setEditBuffer(blob: Uint8Array, settle = 0): void {
    this.calls.push('buffer');
    super.setEditBuffer(blob, settle);
  }

  override loadPreset(preset: number, setlist = 0, settle = 0) {
    this.calls.push('load');
    return super.loadPreset(preset, setlist, settle);
  }

  override current() {
    this.calls.push('current');
    return super.current();
  }
}

function nativeEditor(options: { name?: string; blob?: Uint8Array } = {}): NativeEditor {
  return new NativeEditor({
    blob: options.blob ?? fixtureBytes('helix-synthetic.bin'),
    ...(options.name ? { name: options.name } : {}),
    valueCounts: helixValueCounts(),
  });
}

function makeSession(options: {
  editor?: NativeEditor;
  name?: string;
  plan?: LiveNativePortOptions['plan'];
  exportDocument?: LiveNativePortOptions['exportDocument'];
} = {}): { session: LiveSessionService; editor: NativeEditor } {
  const editor = options.editor ?? nativeEditor({ ...(options.name ? { name: options.name } : {}) });
  const port = createLiveNativePort({
    sources: helixSources(),
    ...(options.plan ? { plan: options.plan } : {}),
    ...(options.exportDocument ? { exportDocument: options.exportDocument } : {}),
  });
  const session = new LiveSessionService(syntheticCatalog(), {
    editor,
    symbolEntries: helixSymbols(),
    defaults: {},
    clock: new FakeClock(),
    ports: { native: port },
  });
  editor.calls.length = 0;
  return { session, editor };
}

function noticeText(messages: { type: string; text?: string }[]): string {
  return messages.find(message => message.type === 'notice')?.text ?? '';
}

describe('live .hlx import through the native port', () => {
  it('applies an edit plan through the unit commands and adopts the read-back', async () => {
    const { session, editor } = makeSession();
    const original = new Uint8Array(editor.blob);
    const messages = await session.importNativeData(importableHlx(), 'fixture.hlx');
    expect(messages.map(message => message.type)).toEqual(['state', 'dsp', 'notice']);
    expect(noticeText(messages)).toContain('The .hlx chain was applied as edit steps.');
    expect(noticeText(messages)).toContain('block 1: its paired cab is placed');
    expect(editor.calls.some(call => call.startsWith('clear:'))).toBe(true);
    expect(editor.calls).toContain('model:1:0:3');
    expect(editor.calls).toContain('param:1:0:0.25');
    expect(editor.calls).toContain('enabled:1:true');
    expect(Buffer.from(original).equals(Buffer.from(editor.blob))).toBe(false);
    const { sections } = decode(editor.blob);
    const amp = grid(sections, 0)[1] as WireMap;
    expect(blockModel(amp)).toBe(0);
    expect(blockValues(amp)).toEqual([0.25, true, 1]);
    const delay = grid(sections, 0)[2] as WireMap;
    expect(blockModel(delay)).toBe(2);
    expect(blockValues(delay)[0]).toBe(250);
    expect(blockValues(delay)[1]).toBe(0.5);
    expect(blockValues(delay)[2]).toBeCloseTo(0.4, 6);
    expect(blockValues(delay)[3]).toBe(true);
    expect(blockEnabled(delay)).toBe(false);
    expect(Buffer.from(session.blob).equals(Buffer.from(editor.blob))).toBe(true);
    expect(session.currentPreset.modified).toBe(true);
    expect(session.state.blocks.find(block => block.dsp === 0 && block.id === 'block0')?.model)
      .toBe('HD2_AmpTest');
  });

  it('rejects a plan with skipped content before touching the unit', async () => {
    const { session, editor } = makeSession();
    const original = new Uint8Array(editor.blob);
    const messages = await session.importNativeData(
      fixtureBytes('helix-synthetic.hlx'),
      'fixture.hlx',
    );
    expect(messages).toHaveLength(1);
    expect(noticeText(messages)).toContain('would lose content the converter could not place');
    expect(noticeText(messages)).toContain('HD2_Unused');
    expect(editor.calls).toEqual([]);
    expect(Buffer.from(editor.blob).equals(Buffer.from(original))).toBe(true);
  });

  it('rejects incomplete and invalid edit plans', async () => {
    const incomplete = makeSession({
      plan: () => ({ name: 'x' }) as unknown as HlxPlan,
    });
    const incompleteAnswer = await incomplete.session.importNativeData(
      new Uint8Array(),
      'fixture.hlx',
    );
    expect(noticeText(incompleteAnswer)).toContain('its edit plan is incomplete');
    expect(incomplete.editor.calls).toEqual([]);

    const invalidPlan: HlxPlan = {
      name: 'x',
      steps: [{ block: 99, model: 0, paired: null, enabled: true, params: [] }],
      skipped: [],
      warnings: [],
    };
    const invalid = makeSession({ plan: () => invalidPlan });
    const invalidAnswer = await invalid.session.importNativeData(new Uint8Array(), 'fixture.hlx');
    expect(noticeText(invalidAnswer)).toContain('its edit plan has an invalid step');
    expect(invalid.editor.calls).toEqual([]);
  });

  it('keeps .hls and .hlb in the demo even with a native port installed', async () => {
    const { session, editor } = makeSession();
    const messages = await session.importNativeData(new Uint8Array(), 'preset.hls');
    expect(noticeText(messages)).toBe(
      'The live session imports .hlx presets; .hls and .hlb containers remain in the demo.',
    );
    expect(editor.calls).toEqual([]);
  });

  it('restores the previous edit buffer when the unit does not keep the plan', async () => {
    const { session, editor } = makeSession();
    const original = new Uint8Array(editor.blob);
    editor.ignoreParam = { block: 2, index: 0 };
    const messages = await session.importNativeData(importableHlx(), 'fixture.hlx');
    expect(noticeText(messages)).toContain(
      'The unit did not take the .hlx edit; the previous edit buffer was restored:',
    );
    expect(noticeText(messages)).toContain('the unit did not keep the .hlx model changes');
    expect(editor.calls).toContain('buffer');
    expect(Buffer.from(editor.blob).equals(Buffer.from(original))).toBe(true);
    expect(Buffer.from(session.blob).equals(Buffer.from(original))).toBe(true);
    expect(editor.loads).toEqual([[0, 0]]);
    expect(session.currentPreset.modified).toBe(false);
  });

  it('keeps a previously modified preset modified after restoring a failed import', async () => {
    const editor = nativeEditor();
    editor.modified = true;
    const { session } = makeSession({ editor });
    const original = new Uint8Array(editor.blob);
    editor.calls.length = 0;
    editor.failModelAt = 1;
    const messages = await session.importNativeData(importableHlx(), 'fixture.hlx');
    expect(noticeText(messages)).toContain('the previous edit buffer was restored');
    expect(Buffer.from(editor.blob).equals(Buffer.from(original))).toBe(true);
    expect(editor.loads).toHaveLength(0);
    expect(editor.calls).toContain('current');
    expect(session.currentPreset.modified).toBe(true);
  });
});

describe('live .hlx export through the native port', () => {
  it('exports the exact Python document and sanitizes the filename', async () => {
    const { session } = makeSession();
    const exported = await session.exportNativeData('.hls');
    expect(exported?.[0]).toBe('Fixture.hlx');
    expect(exported && Buffer.from(exported[1]).equals(Buffer.from(fixtureBytes('helix-synthetic.hlx'))))
      .toBe(true);
    expect(session.nativeExportError).toBeNull();

    const longName = `${'A'.repeat(39)}/B`;
    const sanitized = makeSession({ name: longName });
    const renamed = await sanitized.session.exportNativeData();
    expect(renamed?.[0]).toBe(`${'A'.repeat(39)}-.hlx`);
  });

  it('reports a conversion error and returns no file', async () => {
    const { session } = makeSession();
    session.blob = new Uint8Array([1, 2, 3]);
    expect(await session.exportNativeData()).toBeNull();
    expect(session.nativeExportError).toContain('The .hlx preset could not be exported:');
  });

  it('uses the injected exporter and clears the export error on success', async () => {
    const { session, editor } = makeSession();
    const errorSession = makeSession({
      exportDocument: () => {
        throw new Error('synthetic conversion failure');
      },
    });
    expect(await errorSession.session.exportNativeData()).toBeNull();
    expect(errorSession.session.nativeExportError).toBe(
      'The .hlx preset could not be exported: synthetic conversion failure',
    );

    const fixed = makeSession({
      exportDocument: () => new Uint8Array([9]),
    });
    expect(await fixed.session.exportNativeData()).toEqual(['Fixture.hlx', new Uint8Array([9])]);
    expect(fixed.session.nativeExportError).toBeNull();
    expect(editor.calls).toEqual([]);
  });
});
