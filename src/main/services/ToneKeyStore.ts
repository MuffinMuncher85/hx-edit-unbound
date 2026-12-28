// The saved TONE3000 Publishable Key. Free of Electron imports so node --test can check it.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const KEY_PREFIX = 't3k_pub_';

export interface ToneKeyOptions {
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
}

export interface IToneKeyStore extends ToneKeyOptions {
  keyFile(options?: ToneKeyOptions): string;
  keySaved(options?: ToneKeyOptions): boolean;
  readKey(options?: ToneKeyOptions): string;
  validKey(value: unknown): boolean;
  writeKey(value: unknown, options?: ToneKeyOptions): boolean;
  removeKey(options?: ToneKeyOptions): boolean;
}

export class ToneKeyStore implements IToneKeyStore {
  constructor(private readonly defaults: ToneKeyOptions = {}) {}

  keyFile(options: ToneKeyOptions = {}): string {
    const { platform, home, env } = this.resolve(options);
    const base = platform === 'darwin'
      ? path.join(home, 'Library', 'Application Support')
      : (env.LOCALAPPDATA || home);
    return path.join(base, 'HX Edit NAM', 'tone3000-publishable-key');
  }

  validKey(value: unknown): boolean {
    return typeof value === 'string' && value.startsWith(KEY_PREFIX) && !/\s/.test(value);
  }

  readKey(options: ToneKeyOptions = {}): string {
    try {
      return fs.readFileSync(this.keyFile(options), 'utf8').trim();
    } catch {
      return '';
    }
  }

  keySaved(options: ToneKeyOptions = {}): boolean {
    return this.validKey(this.readKey(options));
  }

  writeKey(value: unknown, options: ToneKeyOptions = {}): boolean {
    if (!this.validKey(value) || typeof value !== 'string') return false;
    const file = this.keyFile(options);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, value, { encoding: 'utf8', mode: 0o600 });
    return true;
  }

  removeKey(options: ToneKeyOptions = {}): boolean {
    try {
      fs.unlinkSync(this.keyFile(options));
      return true;
    } catch {
      return false;
    }
  }

  private resolve(options: ToneKeyOptions): Required<ToneKeyOptions> {
    return {
      platform: options.platform ?? this.defaults.platform ?? process.platform,
      home: options.home ?? this.defaults.home ?? os.homedir(),
      env: options.env ?? this.defaults.env ?? process.env,
    };
  }
}
