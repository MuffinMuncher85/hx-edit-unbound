import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { writeBytesAtomic, writeJsonAtomic, writeTextAtomic } from '../../src/main/services/AtomicFile';

const folders: string[] = [];
async function workspace(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'hx-atomic-test-'));
  folders.push(folder);
  return folder;
}

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

describe('atomic file writes', () => {
  it('creates parent folders and replaces existing bytes', async () => {
    const folder = await workspace();
    const path = join(folder, 'nested', 'data.bin');
    await writeBytesAtomic(path, new Uint8Array([1, 2, 3]));
    expect(Array.from(await readFile(path))).toEqual([1, 2, 3]);
    await writeTextAtomic(path, 'hello');
    expect(await readFile(path, 'utf8')).toBe('hello');
    expect(await readdir(join(folder, 'nested'))).toEqual(['data.bin']);
  });

  it('writes formatted JSON with a trailing newline and optional sorted keys', async () => {
    const folder = await workspace();
    const path = join(folder, 'value.json');
    await writeJsonAtomic(path, { b: 1, a: { z: 2, y: 3 } }, { indent: 2, sortKeys: true });
    expect(await readFile(path, 'utf8')).toBe('{\n  "a": {\n    "y": 3,\n    "z": 2\n  },\n  "b": 1\n}\n');
  });

  it('leaves no temporary file behind', async () => {
    const folder = await workspace();
    await writeTextAtomic(join(folder, 'one.txt'), 'one');
    expect(await readdir(folder)).toEqual(['one.txt']);
  });
});
