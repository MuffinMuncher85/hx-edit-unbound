// Chooses the session host for this launch: the TypeScript live USB session when an editable Helix is on USB,
// otherwise the TypeScript demo. There is no Python session host.

import { TS_DEMO_ENV } from "../services/DemoHost";

export type SessionMode = "ts-demo" | "live";

export interface SessionModeChoice {
  mode: SessionMode;
  reason: string;
}

/** Chooses the session mode. */
export async function chooseSessionMode(
  env: NodeJS.ProcessEnv,
  detectHelix: () => Promise<unknown | null>,
): Promise<SessionModeChoice> {
  const forced = env[TS_DEMO_ENV];
  if (forced === "1" || forced === "true") {
    return { mode: "ts-demo", reason: TS_DEMO_ENV + " forces the TypeScript demo" };
  }
  try {
    const device = await detectHelix();
    if (device) return { mode: "live", reason: "an editable Helix is on USB; using the TypeScript live session" };
    return { mode: "ts-demo", reason: "no editable Helix is on USB; using the TypeScript demo" };
  } catch (error) {
    return {
      mode: "ts-demo",
      reason:
        "USB detection was unavailable (" +
        (error instanceof Error ? error.message : String(error)) +
        "); using the TypeScript demo",
    };
  }
}
