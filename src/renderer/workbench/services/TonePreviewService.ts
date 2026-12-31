// Renderer tone-preview actions. On store-capable firmware the live slot action routes a preview through a temporary
// capture-store location; on IR-slot firmware it keeps the existing slot-128 preview path.

type PreviewAsk = (name: string, value?: unknown) => void;

/** Starts or ends a preview on the selected NAM block through the live slot service. */
export function toggleCapturePreview(ask: PreviewAsk, captureId: string, active: boolean): void {
  if (active) ask("levels", { do: "end" });
  else ask("levels", { do: "pick", arg: captureId });
}
