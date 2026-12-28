import { describe, expect, it } from 'vitest';

import {
  controlsFor,
  decode,
  forBlock,
  setBypassFootswitch,
  setController,
} from '../../src/domain/backend/helix';
import { LiveSessionService } from '../../src/domain/backend/live';
import type { LiveEditorChannel, LiveSessionOptions } from '../../src/domain/backend/live';
import {
  FOOTSWITCH_OP,
  K_LED,
  K_MOMENTARY,
  K_NAME,
  K_SWITCH,
  SWITCH_COLOUR_AUTO_OP,
  SWITCH_COLOUR_OP,
  SWITCH_LABEL_CLEAR_OP,
  SWITCH_LABEL_OP,
  SWITCH_TYPE_OP,
} from '../../src/domain/backend/live/liveAssignmentShared';
import type { UsbMap, UsbValue } from '../../src/domain/backend/usb/types';
import type { ServerMessage } from '../../src/shared/protocol/messages';
import {
  FakeLiveEditor,
  liveCatalog,
  liveDefaults,
  liveSymbolEntries,
  rewrittenBlob,
} from './fixtures/liveSessionFixture';

type ChannelEditor = FakeLiveEditor & { editor?: LiveEditorChannel };

interface SwitchState {
  label: string;
  color: number;
  momentary: boolean;
}

function numberArg(params: UsbMap | null, key: number): number | null {
  const value = params?.get(key);
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

class AssignmentChannel implements LiveEditorChannel {
  readonly calls: { command: number; params: UsbMap | null }[] = [];
  failOn: number | null = null;
  private readonly states = new Map<number, SwitchState>();

  set(number: number, state: SwitchState): void {
    this.states.set(number, { ...state });
  }

  private state(number: number): SwitchState {
    const found = this.states.get(number);
    if (found) return found;
    const created = { label: '', color: 0, momentary: false };
    this.states.set(number, created);
    return created;
  }

  private reply(number: number): UsbMap {
    const state = this.state(number);
    return new Map<unknown, UsbValue>([
      [K_NAME, state.label],
      [K_MOMENTARY, state.momentary],
      [K_LED, state.color],
    ]);
  }

  private apply(command: number, key: number, params: UsbMap | null): void {
    const state = this.state(key + 1);
    if (command === SWITCH_TYPE_OP) state.momentary = Boolean(params?.get(K_MOMENTARY));
    else if (command === SWITCH_LABEL_OP) state.label = String(params?.get(K_NAME) ?? '');
    else if (command === SWITCH_LABEL_CLEAR_OP) state.label = '';
    else if (command === SWITCH_COLOUR_OP) state.color = Number(params?.get(K_LED) ?? 0);
    else if (command === SWITCH_COLOUR_AUTO_OP) state.color = 0;
  }

  request(command: number, params?: UsbValue | null): UsbValue {
    const args = params instanceof Map ? (params as UsbMap) : null;
    this.calls.push({ command, params: args });
    if (this.failOn === command) throw new Error('the unit refused the footswitch command');
    const number = numberArg(args, K_SWITCH);
    if (command === FOOTSWITCH_OP) return this.reply(number ?? 0);
    if (number === null) return null;
    this.apply(command, number, args);
    return null;
  }
}

function withChannel(editor: FakeLiveEditor, channel: AssignmentChannel): ChannelEditor {
  const attached = editor as ChannelEditor;
  attached.editor = channel;
  return attached;
}

function assignedBlob(): Uint8Array {
  return rewrittenBlob(sections => {
    setController(sections, 0, 1, 0, 2, 19, { min: 0, max: 1 });
    setBypassFootswitch(sections, 1, 1, true);
  });
}

function makeSession(
  editor: FakeLiveEditor = new FakeLiveEditor(),
  options: Partial<LiveSessionOptions> = {},
): LiveSessionService {
  return new LiveSessionService(liveCatalog(), {
    editor,
    symbolEntries: liveSymbolEntries(),
    defaults: liveDefaults(),
    ...options,
  });
}

function ask(session: LiveSessionService, value: unknown): ServerMessage[] {
  const answer = session.handle({ name: 'assign', value });
  if (!Array.isArray(answer)) throw new Error('the live session answered asynchronously');
  return answer;
}

function noticeText(messages: ServerMessage[]): string {
  const first = messages[0] as { text?: string } | undefined;
  return first?.text ?? '';
}

function lastSections(editor: FakeLiveEditor) {
  return decode(editor.writes[editor.writes.length - 1]!).sections;
}

function paramsOf(channel: AssignmentChannel, command: number): UsbMap | null {
  return channel.calls.find(call => call.command === command)?.params ?? null;
}

describe('live assignment reading', () => {
  it('reads controls, snapshots and the bypass footswitch configuration for the selected block', () => {
    const channel = new AssignmentChannel();
    channel.set(1, { label: 'Lead', color: 3, momentary: true });
    const editor = withChannel(new FakeLiveEditor({ blob: assignedBlob() }), channel);
    const session = makeSession(editor);
    expect((session.handle({ name: 'select', value: { dsp: 0, id: 'block0' } }) as ServerMessage[])[0]?.type)
      .toBe('state');
    const assignment = session.state.assign!;
    expect(assignment.controls.Drive).toEqual({
      controller: 19,
      min: 0,
      max: 1,
      cc: 0,
      snapshotOff: false,
    });
    expect(assignment.controls.Bass).toEqual({
      controller: 0,
      min: 0,
      max: 1,
      cc: 0,
      snapshotOff: false,
    });
    expect(assignment.snapshots).toHaveLength(8);
    expect(assignment.snapshots?.[1]?.values.Drive).toBeCloseTo(0.8, 5);
    expect(assignment.footswitch).toEqual({
      index: 1,
      label: 'Lead',
      color: 3,
      momentary: true,
      enabled: true,
      cc: 0,
    });
    expect(channel.calls[0]?.command).toBe(FOOTSWITCH_OP);
    expect(channel.calls[0]?.params?.get(K_SWITCH)).toBe(1);
  });

  it('recomputes the assignment state when the poll adopts a unit-side change', () => {
    const editor = new FakeLiveEditor();
    const session = makeSession(editor);
    expect(session.state.assign?.controls.Drive?.controller).toBe(0);
    expect(session.deviceStatus().changed).toBe(false);
    editor.blob = assignedBlob();
    expect(session.deviceStatus().changed).toBe(true);
    expect(session.state.assign?.controls.Drive?.controller).toBe(19);
    expect(session.state.assign?.footswitch.index).toBe(1);
  });
});

describe('live assignment writes', () => {
  it('writes controller, range, MIDI CC and bypass footswitch assignments', () => {
    const editor = new FakeLiveEditor();
    const session = makeSession(editor);
    ask(session, { field: 'controller', key: 'Drive', value: 18 });
    expect(session.state.assign?.controls.Drive?.controller).toBe(18);
    ask(session, { field: 'min', key: 'Drive', value: 0.2 });
    ask(session, { field: 'max', key: 'Drive', value: 0.8 });
    ask(session, { field: 'cc', key: 'Drive', value: 42 });
    expect(session.state.assign?.controls.Drive).toMatchObject({
      controller: 18,
      min: 0.2,
      max: 0.8,
      cc: 42,
    });
    let sections = lastSections(editor);
    const written = controlsFor(sections, 0, 1, 2).get(0);
    expect(written?.controller).toBe(18);
    expect(written?.cc).toBe(42);
    expect(written?.min).toBeCloseTo(0.2, 5);
    expect(written?.max).toBeCloseTo(0.8, 5);

    ask(session, { field: 'fsIndex', value: 2 });
    expect(session.state.assign?.footswitch.index).toBe(2);
    sections = lastSections(editor);
    expect(forBlock(sections, 1).find(item => item.kind === 'bypass')?.source).toBe(7);

    ask(session, { field: 'fsCc', value: 7 });
    expect(session.state.assign?.footswitch.index).toBe(2);
    expect(session.state.assign?.footswitch.cc).toBe(7);
    sections = lastSections(editor);
    const bypasses = forBlock(sections, 1).filter(item => item.kind === 'bypass');
    expect(bypasses.map(item => item.source).sort((left, right) => left - right)).toEqual([7, 18]);
    expect(bypasses.find(item => item.source === 18)?.cc).toBe(7);
    expect(editor.writes).toHaveLength(6);
  });

  it('writes footswitch label, colour and momentary through the editor channel and reads them back', () => {
    const channel = new AssignmentChannel();
    channel.set(1, { label: '', color: 0, momentary: false });
    const editor = withChannel(new FakeLiveEditor({ blob: assignedBlob() }), channel);
    const session = makeSession(editor);
    session.catalog.ledColors = ['Off', 'Red', 'Green', 'Blue'];

    ask(session, { field: 'fsLabel', value: 'Lead' });
    expect(session.state.assign?.footswitch.label).toBe('Lead');
    expect(paramsOf(channel, SWITCH_LABEL_OP)?.get(K_NAME)).toBe('Lead');
    expect(paramsOf(channel, SWITCH_LABEL_OP)?.get(K_SWITCH)).toBe(0);

    ask(session, { field: 'fsColor', value: 3 });
    expect(session.state.assign?.footswitch.color).toBe(3);
    expect(paramsOf(channel, SWITCH_COLOUR_OP)?.get(K_LED)).toBe(3);

    ask(session, { field: 'fsMomentary', value: true });
    expect(session.state.assign?.footswitch.momentary).toBe(true);
    expect(paramsOf(channel, SWITCH_TYPE_OP)?.get(K_MOMENTARY)).toBe(true);

    ask(session, { field: 'fsColor', value: 0 });
    expect(session.state.assign?.footswitch.color).toBe(0);
    expect(paramsOf(channel, SWITCH_COLOUR_AUTO_OP)).not.toBeNull();

    ask(session, { field: 'fsLabel', value: '' });
    expect(session.state.assign?.footswitch.label).toBe('');
    expect(paramsOf(channel, SWITCH_LABEL_CLEAR_OP)).not.toBeNull();
    expect(editor.writes).toHaveLength(0);
  });

  it('reports invalid and unsupported requests without writing the preset', () => {
    const editor = new FakeLiveEditor();
    const session = makeSession(editor);
    const expectNotice = (value: unknown, text: string): void => {
      const answer = ask(session, value);
      expect(answer[0]?.type).toBe('notice');
      expect(noticeText(answer)).toContain(text);
    };
    expectNotice(null, 'Invalid assignment request.');
    expectNotice({ field: 'controller', key: 'Drive', value: true }, 'Invalid controller.');
    expectNotice({ field: 'controller', key: 'Drive', value: 20 }, 'Invalid controller.');
    expectNotice({ field: 'controller', key: 'Drive', value: '18' }, 'Invalid controller.');
    expectNotice({ field: 'controller', key: 'Nope', value: 18 }, 'That control is not on this block.');
    expectNotice({ field: 'min', key: 'Drive', value: 0.2 }, 'Assign a controller before setting its range.');
    expectNotice({ field: 'cc', key: 'Drive', value: 7 }, 'Choose MIDI CC as the controller first.');
    expectNotice({ field: 'fsIndex', value: 0 }, 'Choose a Helix Floor footswitch from 1 to 11.');
    expectNotice({ field: 'fsIndex', value: 12 }, 'Choose a Helix Floor footswitch from 1 to 11.');
    expectNotice({ field: 'fsMomentary', value: true }, 'Choose a footswitch first.');
    expectNotice({ field: 'fsLabel', value: 'Lead' }, 'Choose a footswitch first.');
    expectNotice({ field: 'fsColor', value: 1 }, 'Choose a footswitch first.');
    expectNotice({ field: 'banana', value: 1 }, 'not available');
    expect(editor.writes).toHaveLength(0);

    session.state.selected = { dsp: 0, id: 'inputA' };
    const nonChain = ask(session, { field: 'controller', key: 'noiseGate', value: 18 });
    expect(noticeText(nonChain)).toContain('Select a chain block');
    expect(editor.writes).toHaveLength(0);
  });

  it('rejects bad values once a controller and a footswitch are assigned', () => {
    const editor = new FakeLiveEditor({ blob: assignedBlob() });
    const session = makeSession(editor);
    expect(noticeText(ask(session, { field: 'min', key: 'Drive', value: 2 })))
      .toContain('range is not valid');
    expect(noticeText(ask(session, { field: 'max', key: 'Drive', value: 'loud' })))
      .toContain('Invalid control value');
    expect(noticeText(ask(session, { field: 'fsColor', value: 3 }))).toContain('Invalid LED colour.');
    expect(noticeText(ask(session, { field: 'fsColor', value: -1 }))).toContain('Invalid LED colour.');
    expect(noticeText(ask(session, { field: 'fsLabel', value: '12345678901234567' })))
      .toContain('at most 16 ASCII');
    expect(noticeText(ask(session, { field: 'fsLabel', value: 'é' }))).toContain('at most 16 ASCII');
    expect(noticeText(ask(session, { field: 'fsMomentary', value: 'yes' })))
      .toContain('Choose a footswitch first.');
    expect(editor.writes).toHaveLength(0);

    const midiEditor = new FakeLiveEditor();
    const midiSession = makeSession(midiEditor);
    ask(midiSession, { field: 'controller', key: 'Drive', value: 18 });
    expect(noticeText(ask(midiSession, { field: 'cc', key: 'Drive', value: true })))
      .toContain('Invalid CC number.');
    expect(noticeText(ask(midiSession, { field: 'cc', key: 'Drive', value: 128 })))
      .toContain('Invalid CC number.');
    expect(midiEditor.writes).toHaveLength(1);
  });

  it('rolls back a failed switch opcode and a table that refuses the change', () => {
    const channel = new AssignmentChannel();
    channel.failOn = SWITCH_LABEL_OP;
    const editor = withChannel(new FakeLiveEditor({ blob: assignedBlob() }), channel);
    const session = makeSession(editor);
    const before = Buffer.from(editor.blob);
    const assignment = structuredClone(session.state.assign);
    const failed = ask(session, { field: 'fsLabel', value: 'Lead' });
    expect(noticeText(failed)).toContain('the unit refused');
    expect(editor.writes).toHaveLength(0);
    expect(Buffer.from(editor.blob).equals(before)).toBe(true);
    expect(session.state.assign).toEqual(assignment);

    const broken = new FakeLiveEditor({
      blob: rewrittenBlob(sections => { sections.set(4, new Map()); }),
    });
    const brokenSession = makeSession(broken);
    const refused = ask(brokenSession, {
      field: 'controller',
      key: 'Drive',
      value: 18,
    });
    expect(noticeText(refused)).toContain('cannot hold that change');
    expect(broken.writes).toHaveLength(0);
    expect(brokenSession.state.assign?.controls.Drive?.controller).toBe(0);
  });

  it('degrades cleanly on a unit without the footswitch editor channel', () => {
    const editor = new FakeLiveEditor({ blob: assignedBlob() });
    const session = makeSession(editor);
    expect(session.state.assign?.footswitch).toMatchObject({
      index: 1,
      label: '',
      color: 0,
      momentary: false,
    });
    const answer = ask(session, { field: 'fsLabel', value: 'Lead' });
    expect(noticeText(answer)).toContain('no footswitch settings available');
    expect(noticeText(ask(session, { field: 'fsMomentary', value: true })))
      .toContain('no footswitch settings available');
    expect(editor.writes).toHaveLength(0);
  });
});
