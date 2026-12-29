// Chooses the session host for this launch: the TypeScript live USB session when an editable Helix is on USB,
// otherwise the TypeScript demo. The Python host remains only as an explicit oracle override.

import { TS_DEMO_ENV } from "../services/DemoHost";

export type SessionMode = "ts-demo" | "live" | "python";

export interface SessionModeChoice {
  mode: SessionMode;
  reason: string;
}

export async function chooseSessionMode(
  env: NodeJS.ProcessEnv,
  detectHelix: () => Promise<unknown | null>,
): Promise<SessionModeChoice> {
  const forced = env[TS_DEMO_ENV];
  if (forced === "1" || forced === "true")
    return { mode: "ts-demo", reason: TS_DEMO_ENV + " forces the TypeScript demo" };
  if (forced === "0" || forced === "false")
    return { mode: "python", reason: TS_DEMO_ENV + "=0 forces the Python backend" };
  if (env.HX_UNBOUND_FORCE_PYTHON === "1")
    return { mode: "python", reason: "HX_UNBOUND_FORCE_PYTHON forces the Python backend" };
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
