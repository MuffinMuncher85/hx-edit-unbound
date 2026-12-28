// The live library's optional NAM converter: the same Python sidecar the demo uses, when its files exist.

import { existsSync } from 'node:fs';
import path from 'node:path';

import type { NamConverterPort } from '../../domain/backend/session/types';
import type { INamProcessor } from '../../domain/backend/nam';
import { NamSidecarConverter } from './NamConverterAdapter';
import { NamSidecarClient } from './NamSidecarClient';
import { namConverterScript, namSidecarScript, repoRoot } from './paths';

export interface LiveNamConverter {
  converter: NamConverterPort;
  processor: INamProcessor;
  converterPath: string;
  requirementsPath: string;
  env: Record<string, string>;
  close: () => Promise<void>;
}

export interface LiveNamConverterOptions {
  env?: Record<string, string | undefined>;
  backendRoot?: string;
}

function stringEnv(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

function converterPath(env: Record<string, string | undefined>, backendRoot?: string): string {
  if (backendRoot) {
    const bundled = path.join(backendRoot, 'lib', 'nam', 'nam2ir.py');
    if (existsSync(bundled)) return bundled;
  }
  return namConverterScript({ env: stringEnv(env) });
}

function sidecarPath(env: Record<string, string | undefined>, backendRoot?: string): string {
  if (backendRoot) {
    const bundled = path.join(backendRoot, 'sidecar', 'nam', 'server.py');
    if (existsSync(bundled)) return bundled;
  }
  return namSidecarScript({ env: stringEnv(env) });
}

function runtimeCommand(backendRoot?: string): string | null {
  if (!backendRoot) return null;
  const windows = process.platform === 'win32';
  const command = windows
    ? path.join(backendRoot, 'runtime', 'python.exe')
    : path.join(backendRoot, 'runtime', 'bin', 'python3.13');
  return existsSync(command) ? command : null;
}

function venvCommand(): string | null {
  const windows = process.platform === 'win32';
  const command = path.join(
    repoRoot(),
    '.venv',
    windows ? 'Scripts' : 'bin',
    windows ? 'python.exe' : 'python3',
  );
  return existsSync(command) ? command : null;
}

function sidecarCommand(env: Record<string, string | undefined>, backendRoot?: string): string {
  const explicit = env.HX_EDIT_NAM_PYTHON || env.HX_EDIT_UNBOUND_PYTHON;
  if (explicit) return explicit;
  return runtimeCommand(backendRoot) ?? venvCommand() ?? (process.platform === 'win32' ? 'python' : 'python3');
}

function requirementsPath(env: Record<string, string | undefined>, backendRoot?: string): string {
  if (backendRoot) {
    const bundled = path.join(backendRoot, 'requirements-train.txt');
    if (existsSync(bundled)) return bundled;
  }
  return path.join(repoRoot(), 'lib', 'legacy', 'requirements-train.txt');
}

export function createLiveNamConverter(options: LiveNamConverterOptions): LiveNamConverter | undefined {
  const env = options.env ?? {};
  const converter = converterPath(env, options.backendRoot);
  const sidecar = sidecarPath(env, options.backendRoot);
  if (!existsSync(converter) || !existsSync(sidecar)) return undefined;
  const client = new NamSidecarClient({
    command: sidecarCommand(env, options.backendRoot),
    script: sidecar,
    cwd: options.backendRoot && existsSync(path.join(options.backendRoot, 'lib', 'nam'))
      ? options.backendRoot
      : repoRoot(),
    env: stringEnv(env),
  });
  return {
    converter: new NamSidecarConverter({
      client,
      converter,
      sidecar,
      workspace: env.TMPDIR || env.TEMP || undefined,
    }),
    processor: client,
    converterPath: converter,
    requirementsPath: requirementsPath(env, options.backendRoot),
    env: stringEnv(env),
    close: () => client.dispose(),
  };
}
