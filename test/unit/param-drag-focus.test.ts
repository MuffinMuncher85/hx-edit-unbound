// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";

import { createParamTools } from "../../src/renderer/shared/controls/useParamDrag";

describe("parameter drag focus loss", () => {
  it("releases an active pointer drag when the window loses focus", () => {
    const el = document.createElement("div");
    el.innerHTML = '<div class="dial"></div>';
    document.body.appendChild(el);
    const dial = el.querySelector<HTMLElement>(".dial")!;
    dial.setPointerCapture = () => undefined;
    const asks: [string, unknown][] = [];
    const tools = createParamTools({
      getCatalog: () => ({}),
      getState: () => ({ values: { Drive: 0.5 } }),
      ask: (name, value) => asks.push([name, value]),
    });
    tools.wireControl(el, { id: "Drive", min: 0, max: 1, kind: "float" }, { dsp: 0, id: "block0" }, () => undefined);

    dial.dispatchEvent(new PointerEvent("pointerdown", { button: 0, pointerId: 1, clientY: 100, bubbles: true }));
    dial.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientY: 50, bubbles: true }));
    window.dispatchEvent(new Event("blur"));

    const phases = asks.map(([, value]) => (value as { phase?: string }).phase);
    expect(phases).toContain("begin");
    expect(phases.at(-1)).toBe("end");
    document.body.innerHTML = "";
  });
});
