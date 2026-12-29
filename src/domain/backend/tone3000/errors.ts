// TONE3000's user-facing failures (tone3000.ToneError).

export class ToneError extends Error {
  /** Initializes the ToneError instance and its dependencies. */
  constructor(message: string) {
    super(message);
    this.name = "ToneError";
  }
}

/** tone_session._message: what a failed selection shows in its status. */
export function toneErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message.trim() || error.name;
  if (typeof error === "string") return error.trim() || "Error";
  const text = String(error).trim();
  return text || "Error";
}
