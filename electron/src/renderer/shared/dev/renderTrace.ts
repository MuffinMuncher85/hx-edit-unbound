// Opt-in render trace used by the render-isolation tests. It is a no-op unless a test installs the callback.

interface TraceGlobal {
  __HX_RENDER_TRACE__?: (name: string) => void;
}

/** Records that a component function rendered when a test has installed the trace callback. */
export function traceRender(name: string): void {
  (globalThis as TraceGlobal).__HX_RENDER_TRACE__?.(name);
}
