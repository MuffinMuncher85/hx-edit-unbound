// The live library's optional NAM converter: the same Python sidecar the demo uses, when its files exist.

import { existsSync } from "node:fs";

import type { NamConverterPort } from "../../domain/backend/session/types";
import type { INamProcessor } from "../../domain/backend/nam";
import { NamSidecarClient } from "./NamSidecarClient";
import { NamSidecarConverter } from "./NamConverterAdapter";
import { PythonRuntimeLocator } from "./PythonRuntimeLocator";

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
  platform?: NodeJS.Platform;
  root?: string;
  packaged?: boolean;
}

/** Implements the `stringEnv` helper in the live library converter module. */
function stringEnv(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

/** Creates the live NAM converter. */
export function createLiveNamConverter(options: LiveNamConverterOptions): LiveNamConverter | undefined {
  const env = options.env ?? {};
  const runtime = new PythonRuntimeLocator({
    env,
    ...(options.backendRoot ? { backendRoot: options.backendRoot } : {}),
    ...(options.platform ? { platform: options.platform } : {}),
    ...(options.root ? { root: options.root } : {}),
    ...(options.packaged !== undefined ? { packaged: options.packaged } : {}),
  }).resolve().runtime;
  if (!runtime || !existsSync(runtime.converter) || !existsSync(runtime.script)) return undefined;
  const client = new NamSidecarClient({
    command: runtime.command,
    script: runtime.script,
    cwd: runtime.cwd,
    env: stringEnv(env),
  });
  return {
    converter: new NamSidecarConverter({
      client,
      converter: runtime.converter,
      sidecar: runtime.script,
      workspace: env.TMPDIR || env.TEMP || undefined,
    }),
    processor: client,
    converterPath: runtime.converter,
    requirementsPath: runtime.requirements,
    env: stringEnv(env),
    /** Implements the `close` operation. */
    close: () => client.dispose(),
  };
}
